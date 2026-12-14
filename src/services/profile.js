'use strict';

const { badRequest, unauthorized, tooManyRequests } = require('../errors');
const { AVATAR_ICONS, AVATAR_COLORS, LIMITS } = require('../constants');
const { nonEmptyString, checkNewPassword } = require('./validate');
const { publicUser } = require('./publicUser');

const CHANGEABLE = ['displayName', 'avatar'];

// A person looking after their own account. Every function takes the signed-in user's id, so there is
// no way to name someone else. Everything is checked before anything is written.
module.exports = function profileService({ db, repos, hasher, loginLimiter }) {
  async function requireUser(userId) {
    const user = await repos.users.findById(db, userId);
    if (!user) throw unauthorized('Please sign in to continue.');
    return user;
  }

  // null clears the avatar (initials are shown again); otherwise both parts must be on the lists.
  function avatarFields(avatar) {
    if (avatar === null) return { avatarIcon: null, avatarColor: null };
    const valid = typeof avatar === 'object' && AVATAR_ICONS.includes(avatar.icon) && AVATAR_COLORS.includes(avatar.color);
    if (!valid) throw badRequest('Pick an icon and a colour from the lists.');
    return { avatarIcon: avatar.icon, avatarColor: avatar.color };
  }

  return {
    async update(userId, input) {
      await requireUser(userId);
      const isObject = input !== null && typeof input === 'object' && !Array.isArray(input);
      const keys = isObject ? Object.keys(input) : [];
      if (keys.length === 0 || keys.some((key) => !CHANGEABLE.includes(key))) {
        throw badRequest('You can change only your display name and your avatar.');
      }
      const fields = {};
      if ('displayName' in input) fields.displayName = nonEmptyString(input.displayName, 'Display name', LIMITS.displayName);
      if ('avatar' in input) Object.assign(fields, avatarFields(input.avatar));
      await repos.users.updateProfile(db, userId, fields);
      return publicUser(await repos.users.findById(db, userId));
    },

    // An account with a password must prove it knows the current one; wrong guesses are counted like
    // failed sign-ins. An account made through Google has no password yet and may set a first one.
    // keepSessionId is the session making the change; every other session of this user is closed.
    async changePassword(userId, input, { address = 'unknown', keepSessionId = null } = {}) {
      const user = await requireUser(userId);
      const { currentPassword, newPassword } = input ?? {};
      const wait = loginLimiter.retryAfterMs(address, user.email);
      if (wait > 0) throw tooManyRequests(`Too many attempts. Try again in ${Math.ceil(wait / 60000)} min.`);
      const checked = checkNewPassword(newPassword);
      if (user.password_hash) {
        const known = typeof currentPassword === 'string' && Buffer.byteLength(currentPassword) <= LIMITS.passwordBytes
          && (await hasher.verify(currentPassword, user.password_hash));
        if (!known) {
          loginLimiter.recordFailure(address, user.email);
          throw badRequest('The current password is not right.');
        }
        loginLimiter.clear(address, user.email);
      }
      await repos.users.setPasswordHash(db, userId, await hasher.hash(checked));
      // Anyone else holding a sign-in for this account (a forgotten shared computer, a stolen cookie)
      // is signed out now; the session that made the change stays.
      await repos.sessions.removeOthersOf(db, userId, keepSessionId);
      // MCP access tokens are sign-ins too: the ones made before the change stop working.
      await repos.tokens.removeAllOf(db, userId);
    },
  };
};
