'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');
const repos = require('../src/data/repos');
const { publicUser } = require('../src/services/publicUser');
const { AVATAR_ICONS, AVATAR_COLORS } = require('../src/constants');

test('AC-78 migration 004 adds empty avatar columns, so every existing user starts with no avatar', async () => {
  const { db, alice } = await setup();
  const columns = (await db.all('PRAGMA table_info(users)')).map((c) => c.name);
  assert.ok(columns.includes('avatar_icon'));
  assert.ok(columns.includes('avatar_color'));
  const row = await db.get('SELECT avatar_icon, avatar_color FROM users WHERE id = ?', [alice.id]);
  assert.equal(row.avatar_icon, null);
  assert.equal(row.avatar_color, null);
});

test('AC-72 a new account has no avatar and has a password; a Google-only account has no password', async () => {
  const { s, alice } = await setup();
  assert.equal(alice.avatar, null);
  assert.equal(alice.hasPassword, true);
  const viaGoogle = await s.auth.signInWithProvider({ provider: 'google', subject: 'g-new', email: 'new@example.com', emailVerified: true });
  assert.equal(viaGoogle.hasPassword, false);
  assert.equal(viaGoogle.avatar, null);
});

test('AC-73 the public user shows an avatar only when both stored keys are on the lists', async () => {
  const row = { id: 1, email: 'a@example.com', display_name: 'A', password_hash: 'x' };
  assert.deepEqual(publicUser({ ...row, avatar_icon: 'quill', avatar_color: 'plum' }).avatar, { icon: 'quill', color: 'plum' });
  assert.equal(publicUser({ ...row, avatar_icon: 'quill', avatar_color: null }).avatar, null);
  assert.equal(publicUser({ ...row, avatar_icon: 'bogus', avatar_color: 'plum' }).avatar, null);
  assert.equal(publicUser({ ...row, avatar_icon: 'quill', avatar_color: 'pink' }).avatar, null);
});

test('AC-73 the avatar lists hold 16 icons and 6 colours, each key once', () => {
  assert.equal(AVATAR_ICONS.length, 16);
  assert.equal(AVATAR_COLORS.length, 6);
  assert.equal(new Set(AVATAR_ICONS).size, 16);
  assert.equal(new Set(AVATAR_COLORS).size, 6);
  assert.throws(() => AVATAR_ICONS.push('x'), TypeError);
});

test('AC-73 the data layer writes only the profile fields it is given, and sets a password hash', async () => {
  const { db, alice } = await setup();
  await repos.users.updateProfile(db, alice.id, { avatarIcon: 'quill', avatarColor: 'plum' });
  let row = await db.get('SELECT * FROM users WHERE id = ?', [alice.id]);
  assert.equal(row.avatar_icon, 'quill');
  assert.equal(row.display_name, 'Alice');
  await repos.users.updateProfile(db, alice.id, { displayName: 'Alicia', avatarIcon: null, avatarColor: null });
  row = await db.get('SELECT * FROM users WHERE id = ?', [alice.id]);
  assert.equal(row.display_name, 'Alicia');
  assert.equal(row.avatar_icon, null);
  await repos.users.updateProfile(db, alice.id, {});
  await repos.users.setPasswordHash(db, alice.id, 'hashed:new');
  assert.equal((await db.get('SELECT password_hash FROM users WHERE id = ?', [alice.id])).password_hash, 'hashed:new');
});

test('AC-75 the data layer lists how an account can sign in', async () => {
  const { s, db, alice } = await setup();
  assert.deepEqual(await repos.users.identityProviders(db, alice.id), []);
  const viaGoogle = await s.auth.signInWithProvider({ provider: 'google', subject: 'g-alice', email: 'alice@example.com', emailVerified: true });
  assert.equal(viaGoogle.id, alice.id);
  assert.deepEqual(await repos.users.identityProviders(db, alice.id), ['google']);
});

const { thrown } = require('./helpers');
const stored = (db, id) => db.get('SELECT * FROM users WHERE id = ?', [id]);

test('AC-72 a new display name is trimmed and saved; spaces only, 61 characters and a number are refused and change nothing', async () => {
  const { s, db, alice } = await setup();
  assert.equal((await s.profile.update(alice.id, { displayName: '  Ana  ' })).displayName, 'Ana');
  assert.equal((await stored(db, alice.id)).display_name, 'Ana');
  for (const bad of ['   ', 'x'.repeat(61), 42, null]) {
    assert.equal((await thrown(() => s.profile.update(alice.id, { displayName: bad }))).status, 400, String(bad));
  }
  assert.equal((await stored(db, alice.id)).display_name, 'Ana');
  assert.equal((await s.profile.update(alice.id, { displayName: 'x'.repeat(60) })).displayName.length, 60);
});

test('AC-72 only displayName and avatar can be changed: an e-mail, an id, a theme, an empty or a non-object request is refused', async () => {
  const { s, db, alice } = await setup();
  for (const bad of [{ email: 'x@y.zz' }, { id: 2 }, { password_hash: 'x' }, { theme: 'parchment' }, {}, null, 'name', ['displayName']]) {
    assert.equal((await thrown(() => s.profile.update(alice.id, bad))).status, 400, JSON.stringify(bad));
  }
  const row = await stored(db, alice.id);
  assert.equal(row.email, 'alice@example.com');
  assert.equal(row.display_name, 'Alice');
});

test('AC-73 an avatar is saved from the lists and can be cleared; anything else is refused and changes nothing', async () => {
  const { s, db, alice } = await setup();
  assert.deepEqual((await s.profile.update(alice.id, { avatar: { icon: 'quill', color: 'plum' } })).avatar, { icon: 'quill', color: 'plum' });
  for (const bad of [{ icon: '<script>', color: 'plum' }, { icon: 'quill', color: 'pink' }, { icon: 'quill' }, { color: 'plum' }, 'quill', 7, {}]) {
    assert.equal((await thrown(() => s.profile.update(alice.id, { avatar: bad }))).status, 400, JSON.stringify(bad));
  }
  assert.equal((await stored(db, alice.id)).avatar_icon, 'quill');
  assert.equal((await s.profile.update(alice.id, { avatar: null })).avatar, null);
  const row = await stored(db, alice.id);
  assert.equal(row.avatar_icon, null);
  assert.equal(row.avatar_color, null);
});

test('AC-73 name and avatar can change in one request, and a bad part stops both', async () => {
  const { s, db, alice } = await setup();
  const user = await s.profile.update(alice.id, { displayName: 'Ana', avatar: { icon: 'key', color: 'navy' } });
  assert.equal(user.displayName, 'Ana');
  assert.equal(user.avatar.icon, 'key');
  assert.equal((await thrown(() => s.profile.update(alice.id, { displayName: 'Bea', avatar: { icon: 'nope', color: 'navy' } }))).status, 400);
  assert.equal((await stored(db, alice.id)).display_name, 'Ana');
});

test('AC-75 the right current password changes the password; a wrong, missing or non-text one is refused with 400', async () => {
  const { s, db, alice } = await setup();
  await s.profile.changePassword(alice.id, { currentPassword: 'password-1', newPassword: 'brand-new-1' });
  assert.equal((await stored(db, alice.id)).password_hash, 'hashed:brand-new-1');
  assert.equal((await s.auth.login({ email: 'alice@example.com', password: 'brand-new-1' })).id, alice.id);
  for (const current of ['wrong', undefined, 123, 'x'.repeat(100)]) {
    const error = await thrown(() => s.profile.changePassword(alice.id, { currentPassword: current, newPassword: 'another-new-2' }));
    assert.equal(error.status, 400, String(current));
    assert.match(error.message, /current password/i);
  }
  assert.equal((await stored(db, alice.id)).password_hash, 'hashed:brand-new-1');
});

test('AC-75 the new password follows the sign-up rules: at least 8 characters, at most 72 bytes, text only', async () => {
  const { s, db, alice } = await setup();
  for (const bad of ['short', 'é'.repeat(37), undefined, 12345678]) {
    assert.equal((await thrown(() => s.profile.changePassword(alice.id, { currentPassword: 'password-1', newPassword: bad }))).status, 400, String(bad));
  }
  assert.equal((await stored(db, alice.id)).password_hash, 'hashed:password-1');
  assert.equal((await thrown(() => s.profile.changePassword(alice.id, undefined))).status, 400);
});

test('AC-75 a Google-only account sets a first password without a current one, then signs in with it', async () => {
  const { s, db } = await setup();
  const social = await s.auth.signInWithProvider({ provider: 'google', subject: 'g-1', email: 'social@example.com', emailVerified: true });
  await s.profile.changePassword(social.id, { newPassword: 'first-password' });
  assert.equal((await stored(db, social.id)).password_hash, 'hashed:first-password');
  assert.equal((await s.auth.login({ email: 'social@example.com', password: 'first-password' })).id, social.id);
  assert.equal((await s.auth.getUser(social.id)).hasPassword, true);
});

test('AC-75 five wrong current passwords from one address lock further attempts, even with the right one', async () => {
  const { s, alice } = await setup();
  for (let i = 0; i < 5; i += 1) {
    assert.equal((await thrown(() => s.profile.changePassword(alice.id, { currentPassword: 'nope', newPassword: 'whatever-1' }, { address: '10.0.0.1' }))).status, 400);
  }
  const locked = await thrown(() => s.profile.changePassword(alice.id, { currentPassword: 'password-1', newPassword: 'whatever-1' }, { address: '10.0.0.1' }));
  assert.equal(locked.status, 429);
  assert.match(locked.message, /Try again in \d+ min/);
  await s.profile.changePassword(alice.id, { currentPassword: 'password-1', newPassword: 'whatever-1' }, { address: '10.0.0.2' });
});

test('AC-76 a user that does not exist is treated as signed out on both profile actions', async () => {
  const { s } = await setup();
  assert.equal((await thrown(() => s.profile.update(9999, { displayName: 'Ghost' }))).status, 401);
  assert.equal((await thrown(() => s.profile.changePassword(9999, { newPassword: 'whatever-1' }))).status, 401);
});

// Sessions are stored with the user id inside their data (see infra/sessionStore.js).
const saveSession = (db, sid, userId) => repos.sessions.save(db, sid, JSON.stringify({ userId, cookie: {} }), '2027-01-01T00:00:00.000Z');
const sessionIds = async (db) => (await db.all('SELECT sid FROM sessions ORDER BY sid')).map((r) => r.sid);

test('AC-84 changing the password signs the account out everywhere else and keeps the session that changed it', async () => {
  const { s, db, alice, bob } = await setup();
  await saveSession(db, 'alice-laptop', alice.id);
  await saveSession(db, 'alice-phone', alice.id);
  await saveSession(db, 'bob-laptop', bob.id);
  await s.profile.changePassword(alice.id, { currentPassword: 'password-1', newPassword: 'brand-new-1' }, { keepSessionId: 'alice-laptop' });
  assert.deepEqual(await sessionIds(db), ['alice-laptop', 'bob-laptop']);
});

test('AC-84 a refused password change signs nobody out', async () => {
  const { s, db, alice } = await setup();
  await saveSession(db, 'alice-laptop', alice.id);
  await saveSession(db, 'alice-phone', alice.id);
  await thrown(() => s.profile.changePassword(alice.id, { currentPassword: 'wrong', newPassword: 'brand-new-1' }, { keepSessionId: 'alice-laptop' }));
  await thrown(() => s.profile.changePassword(alice.id, { currentPassword: 'password-1', newPassword: 'short' }, { keepSessionId: 'alice-laptop' }));
  assert.deepEqual(await sessionIds(db), ['alice-laptop', 'alice-phone']);
});

test('AC-84 a Google-only account that sets a first password also closes its other sessions', async () => {
  const { s, db } = await setup();
  const social = await s.auth.signInWithProvider({ provider: 'google', subject: 'g-2', email: 'social@example.com', emailVerified: true });
  await saveSession(db, 'social-a', social.id);
  await saveSession(db, 'social-b', social.id);
  await s.profile.changePassword(social.id, { newPassword: 'first-password' }, { keepSessionId: 'social-a' });
  assert.deepEqual(await sessionIds(db), ['social-a']);
});

test('R1 a password change also stops the MCP tokens made before it, and leaves other people\'s tokens alone', async () => {
  const { s, alice, bob } = await setup();
  const old = (await s.auth.createToken(alice.id)).token;
  const others = (await s.auth.createToken(bob.id)).token;
  assert.equal((await s.auth.userForToken(old)).id, alice.id);
  await s.profile.changePassword(alice.id, { currentPassword: 'password-1', newPassword: 'brand-new-1' });
  assert.equal((await thrown(() => s.auth.userForToken(old))).status, 401);
  assert.equal((await s.auth.userForToken(others)).id, bob.id);
  const fresh = (await s.auth.createToken(alice.id)).token;
  assert.equal((await s.auth.userForToken(fresh)).id, alice.id);
});
