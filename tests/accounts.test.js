'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, thrown, fakeHasher, NOW } = require('./helpers');
const { createServices } = require('../src/services');
const repos = require('../src/data/repos');

test('AC-1 registering stores a hash and never the plain password', async () => {
  const { db, s } = await setup();
  const user = await s.auth.register({ email: 'New@Example.com', password: 'secret-pass' });
  const row = await db.get('SELECT * FROM users WHERE id = ?', [user.id]);
  assert.notEqual(row.password_hash, 'secret-pass');
  assert.equal(row.password_hash, 'hashed:secret-pass');
  assert.equal(row.email, 'new@example.com');
  assert.equal(user.displayName, 'new');
  assert.equal(user.password_hash, undefined);
});

test('AC-1 registration rejects a bad e-mail, a short password and a duplicate', async () => {
  const { s } = await setup();
  assert.equal((await thrown(() => s.auth.register({ email: 'nope', password: 'password-1' }))).status, 400);
  assert.equal((await thrown(() => s.auth.register({ email: '', password: 'password-1' }))).status, 400);
  assert.equal((await thrown(() => s.auth.register({ email: 'x@example.com', password: 'short' }))).status, 400);
  assert.equal((await thrown(() => s.auth.register({ email: 'x@example.com', password: undefined }))).status, 400);
  assert.equal((await thrown(() => s.auth.register({ email: 'ALICE@example.com', password: 'password-1' }))).status, 409);
});

test('AC-2 a correct e-mail and password signs in', async () => {
  const { s, alice } = await setup();
  const user = await s.auth.login({ email: ' Alice@Example.com ', password: 'password-1' });
  assert.equal(user.id, alice.id);
});

test('AC-2 a wrong password, an unknown e-mail or a non-string e-mail returns 401', async () => {
  const { s } = await setup();
  assert.equal((await thrown(() => s.auth.login({ email: 'alice@example.com', password: 'wrong' }))).status, 401);
  assert.equal((await thrown(() => s.auth.login({ email: 'ghost@example.com', password: 'password-1' }))).status, 401);
  assert.equal((await thrown(() => s.auth.login({ email: undefined, password: 'password-1' }))).status, 401);
});

test('AC-2 a social-only account cannot sign in with a password', async () => {
  const { s } = await setup();
  await s.auth.signInWithProvider({ provider: 'google', subject: 'g-1', email: 'social@example.com', emailVerified: true });
  const error = await thrown(() => s.auth.login({ email: 'social@example.com', password: 'anything-1' }));
  assert.equal(error.status, 401);
});

test('AC-5 getUser returns the public user, and an unknown user id is treated as signed out (401)', async () => {
  const { s, alice } = await setup();
  assert.deepEqual(await s.auth.getUser(alice.id), { id: alice.id, email: 'alice@example.com', displayName: 'Alice', avatar: null, hasPassword: true, providers: [] });
  await s.auth.signInWithProvider({ provider: 'google', subject: 'g-alice-2', email: 'alice@example.com', emailVerified: true });
  assert.deepEqual((await s.auth.getUser(alice.id)).providers, ['google']);
  assert.equal((await thrown(() => s.auth.getUser(9999))).status, 401);
});

test('AC-3 a verified provider e-mail links to the existing account, with no second user', async () => {
  const { db, s, alice } = await setup();
  const viaGoogle = await s.auth.signInWithProvider({ provider: 'google', subject: 'g-alice', email: 'Alice@example.com', emailVerified: true });
  assert.equal(viaGoogle.id, alice.id);
  const again = await s.auth.signInWithProvider({ provider: 'google', subject: 'g-alice', email: 'alice@example.com', emailVerified: true });
  assert.equal(again.id, alice.id);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM users WHERE email = 'alice@example.com'")).n, 1);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM auth_identities')).n, 1);
});

test('AC-3 a verified provider e-mail with no account creates one account', async () => {
  const { s } = await setup();
  const named = await s.auth.signInWithProvider({ provider: 'google', subject: 'g-1', email: 'dora@example.com', emailVerified: true, displayName: 'Dora' });
  assert.equal(named.displayName, 'Dora');
  const unnamed = await s.auth.signInWithProvider({ provider: 'google', subject: 'g-2', email: 'eve@example.com', emailVerified: true });
  assert.equal(unnamed.displayName, 'eve');
});

test('AC-4 an unverified provider e-mail is refused and links nothing', async () => {
  const { db, s } = await setup();
  const error = await thrown(() => s.auth.signInWithProvider({ provider: 'google', subject: 'g-x', email: 'alice@example.com', emailVerified: false }));
  assert.equal(error.status, 403);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM auth_identities')).n, 0);
});

test('AC-43 a token identifies exactly the user it was made for', async () => {
  const { s, alice, bob } = await setup();
  const { token, expiresAt } = await s.auth.createToken(bob.id);
  assert.match(token, /^bcm_[0-9a-f]{64}$/);
  assert.equal(Date.parse(expiresAt) > Date.parse('2026-12-30T00:00:00Z'), true);
  assert.equal((await s.auth.userForToken(token)).id, bob.id);
  assert.notEqual((await s.auth.userForToken(token)).id, alice.id);
});

test('AC-43 a missing, empty, unknown or expired token is refused with 401', async () => {
  const { db, s, alice } = await setup();
  const { token } = await s.auth.createToken(alice.id);
  for (const bad of [undefined, '', 12, 'bcm_not-a-real-token']) {
    assert.equal((await thrown(() => s.auth.userForToken(bad))).status, 401, String(bad));
  }
  await db.run('UPDATE session_tokens SET expires_at = ?', ['2026-11-01T00:00:00.000Z']);
  assert.equal((await thrown(() => s.auth.userForToken(token))).status, 401);
});

test('AC-44 only a hash of the token is stored, never the token itself', async () => {
  const { db, s, alice } = await setup();
  const { token } = await s.auth.createToken(alice.id);
  const row = await db.get('SELECT * FROM session_tokens');
  assert.notEqual(row.token_hash, token);
  assert.equal(JSON.stringify(row).includes(token), false);
  assert.match(row.token_hash, /^[0-9a-f]{64}$/);
});

test('AC-3 R2 linking Google to a password account ends that password, its other sessions and its tokens, so a squatter who registered the address first is locked out', async () => {
  const { db, s, alice, bob } = await setup();
  // "alice" stands for the person who registered the address first, without proving it was theirs.
  const squatterToken = (await s.auth.createToken(alice.id)).token;
  const bobToken = (await s.auth.createToken(bob.id)).token;
  await repos.sessions.save(db, 'squatter-session', JSON.stringify({ userId: alice.id }), '2026-12-31T00:00:00.000Z');
  await repos.sessions.save(db, 'bobs-session', JSON.stringify({ userId: bob.id }), '2026-12-31T00:00:00.000Z');

  const owner = await s.auth.signInWithProvider({ provider: 'google', subject: 'g-owner', email: 'alice@example.com', emailVerified: true });
  assert.equal(owner.id, alice.id);

  assert.equal((await thrown(() => s.auth.login({ email: 'alice@example.com', password: 'password-1' }))).status, 401);
  assert.equal((await thrown(() => s.auth.userForToken(squatterToken))).status, 401);
  assert.equal(await repos.sessions.find(db, 'squatter-session'), undefined);
  // Other people's sign-ins are not touched, and Google still reaches the account.
  assert.equal((await s.auth.userForToken(bobToken)).id, bob.id);
  assert.notEqual(await repos.sessions.find(db, 'bobs-session'), undefined);
  assert.equal((await s.auth.signInWithProvider({ provider: 'google', subject: 'g-owner', email: 'alice@example.com', emailVerified: true })).id, alice.id);
});

test('AC-2 R8 sign-in does the same password work for an unknown e-mail and for an account with no password, so the time does not reveal which e-mails exist', async () => {
  const { db } = await setup();
  let verified = 0;
  const countingHasher = { ...fakeHasher, verify: async (...args) => { verified += 1; return fakeHasher.verify(...args); } };
  const s = createServices({ db, hasher: countingHasher, now: () => NOW });
  await s.auth.signInWithProvider({ provider: 'google', subject: 'g-dora', email: 'dora@example.com', emailVerified: true });

  const known = await thrown(() => s.auth.login({ email: 'alice@example.com', password: 'wrong-password' }));
  assert.equal(known.status, 401);
  assert.equal(verified, 1);

  for (const email of ['nobody@example.com', 'dora@example.com']) {
    verified = 0;
    const refused = await thrown(() => s.auth.login({ email, password: 'wrong-password' }));
    assert.equal(refused.status, 401);
    assert.equal(refused.message, known.message);
    assert.equal(verified, 1, `${email} must cost one password check, like a real account`);
  }
});
