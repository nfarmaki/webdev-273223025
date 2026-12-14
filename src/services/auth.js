'use strict';

const { badRequest, unauthorized, forbidden, conflict, tooManyRequests } = require('../errors');
const crypto = require('node:crypto');
const { nonEmptyString, checkNewPassword } = require('./validate');
const { LIMITS } = require('../constants');
const { isUniqueViolation } = require('../data/errors');
const { publicUser } = require('./publicUser');

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_TAKEN = 'An account with this e-mail already exists.';
const TOKEN_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// hasher is injected ({ hash, verify }) so tests do not need the real bcrypt.
module.exports = function authService({ db, repos, hasher, now, loginLimiter }) {
  // A hash of a random password nobody knows, made once, for sign-ins whose account has no password to check.
  let standIn;
  const standInHash = () => (standIn ||= hasher.hash(crypto.randomBytes(24).toString('hex')));

  // One transaction, so a half-made account is never left behind.
  const linkProvider = ({ provider, subject, email, emailVerified, displayName }) =>
    db.transaction(async (tx) => {
      const known = await repos.users.findIdentity(tx, provider, subject);
      if (known) return publicUser(await repos.users.findById(tx, known.user_id));
      if (!emailVerified) throw forbidden('The provider has not verified this e-mail address.');
      const address = email.trim().toLowerCase();
      const existing = await repos.users.findByEmail(tx, address);
      if (existing && existing.password_hash) {
        // Sign-up does not prove an address is the person's own, so a password that is already there may
        // belong to someone who registered it first. Google has just proved who owns the address: the old
        // password, the other browser sessions and the MCP tokens of the account stop working. The owner can
        // set a new password on the profile page (an account without a password may set a first one).
        await repos.users.setPasswordHash(tx, existing.id, null);
        await repos.sessions.removeOthersOf(tx, existing.id, null);
        await repos.tokens.removeAllOf(tx, existing.id);
      }
      const userId = existing
        ? existing.id
        : await repos.users.insert(tx, { email: address, passwordHash: null, displayName: (displayName || address.split('@')[0]).slice(0, LIMITS.displayName) });
      await repos.users.insertIdentity(tx, userId, provider, subject);
      return publicUser(await repos.users.findById(tx, userId));
    });

  return {
    // A token acts as exactly one user and has no more rights than that user. The raw token is
    // shown once; only its hash is stored.
    async createToken(userId) {
      const token = `bcm_${crypto.randomBytes(32).toString('hex')}`;
      const expiresAt = new Date(now().getTime() + TOKEN_LIFETIME_MS).toISOString();
      await repos.tokens.insert(db, { tokenHash: hashToken(token), userId, expiresAt });
      return { token, expiresAt };
    },

    async userForToken(token) {
      const row = typeof token === 'string' && token !== '' ? await repos.tokens.findByHash(db, hashToken(token)) : undefined;
      if (!row || Date.parse(row.expires_at) <= now().getTime()) {
        throw unauthorized('The access token is missing, invalid or expired.');
      }
      return publicUser(await repos.users.findById(db, row.user_id));
    },

    async register({ email, password, displayName }) {
      const address = nonEmptyString(email, 'E-mail', LIMITS.email).toLowerCase();
      if (!EMAIL_SHAPE.test(address)) throw badRequest('Enter a valid e-mail address.');
      checkNewPassword(password);
      let name = '';
      if (displayName !== undefined && displayName !== null) {
        if (typeof displayName !== 'string') throw badRequest('Display name must be text.');
        name = displayName.trim();
        if (name.length > LIMITS.displayName) throw badRequest(`Display name must be at most ${LIMITS.displayName} characters.`);
      }
      if (await repos.users.findByEmail(db, address)) throw conflict(EMAIL_TAKEN);
      let id;
      try {
        id = await repos.users.insert(db, {
          email: address,
          passwordHash: await hasher.hash(password),
          displayName: name || address.split('@')[0].slice(0, LIMITS.displayName),
        });
      } catch (error) {
        // Two requests for the same e-mail can both pass the check above; the database has the last word.
        if (isUniqueViolation(error)) throw conflict(EMAIL_TAKEN);
        throw error;
      }
      return publicUser(await repos.users.findById(db, id));
    },

    // `address` is where the request came from; failed attempts are counted per account and address.
    async login({ email, password }, { address = 'unknown' } = {}) {
      const normalised = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const wait = loginLimiter.retryAfterMs(address, normalised);
      if (wait > 0) throw tooManyRequests(`Too many sign-in attempts. Try again in ${Math.ceil(wait / 60000)} min.`);
      const user = normalised ? await repos.users.findByEmail(db, normalised) : undefined;
      const secret = String(password);
      // A password no one could have registered (see the 72-byte limit) is wrong; it is not worth hashing.
      let ok = false;
      if (Buffer.byteLength(secret) <= LIMITS.passwordBytes) {
        // An unknown e-mail, or an account with no password (made with Google), is checked against a stand-in
        // hash, so every sign-in does one password check and the response time does not tell which e-mails exist.
        const stored = user?.password_hash || (await standInHash());
        const matches = await hasher.verify(secret, stored);
        ok = matches && Boolean(user?.password_hash);
      }
      if (!ok) {
        loginLimiter.recordFailure(address, normalised);
        throw unauthorized('Invalid email or password.');
      }
      loginLimiter.clear(address, normalised);
      return publicUser(user);
    },

    // Who is behind a session? A session whose user no longer exists is no session.
    async getUser(id) {
      const user = await repos.users.findById(db, id);
      if (!user) throw unauthorized('Please sign in to continue.');
      return { ...publicUser(user), providers: await repos.users.identityProviders(db, id) };
    },

    // One person, one account: link by e-mail only when the provider says the address is verified.
    async signInWithProvider(profile) {
      try {
        return await linkProvider(profile);
      } catch (error) {
        // The same person arriving twice at once (a double-clicked button) can make both requests try to
        // create the account; the database lets one win. The loser tries again and finds what the winner made.
        if (!isUniqueViolation(error)) throw error;
        return linkProvider(profile);
      }
    },
  };
};
