'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, thrown, fakeHasher, NOW } = require('./helpers');
const { createServices } = require('../src/services');
const { createProjectTools } = require('../src/mcp/tools');
const { idParam } = require('../src/routes/http');
const { isUniqueViolation } = require('../src/data/errors');

const longText = (n) => 'x'.repeat(n);
const inAYear = (years) => new Date(NOW.getTime() + years * 365 * 24 * 3600 * 1000).toISOString();

test('AC-63 text longer than its limit is refused with 400 and a sentence naming the limit', async () => {
  const { s, alice } = await setup();
  const club = await s.clubs.createClub(alice.id, { name: 'Limits', capacity: 3 });
  const cases = [
    ['club name', () => s.clubs.createClub(alice.id, { name: longText(101), capacity: 3 }), /100/],
    ['club description', () => s.clubs.createClub(alice.id, { name: 'd', description: longText(1001), capacity: 3 }), /1000/],
    ['book title', () => s.clubs.createBook(alice.id, { title: longText(201), author: 'a' }), /200/],
    ['book author', () => s.clubs.createBook(alice.id, { title: 't', author: longText(101) }), /100/],
    ['meeting topic', () => s.meetings.createMeeting(alice.id, club.id, { startsAt: inAYear(0.1), placeOrLink: 'p', topic: longText(201) }), /200/],
    ['meeting place', () => s.meetings.createMeeting(alice.id, club.id, { startsAt: inAYear(0.1), placeOrLink: longText(201), topic: 't' }), /200/],
    ['meeting question', () => s.meetings.createMeeting(alice.id, club.id, { startsAt: inAYear(0.1), placeOrLink: 'p', topic: 't', questions: [longText(301)] }), /300/],
    ['display name', () => s.auth.register({ email: 'n@example.com', password: 'password-1', displayName: longText(61) }), /60/],
    ['e-mail', () => s.auth.register({ email: `${longText(250)}@example.com`, password: 'password-1' }), /254/],
    ['password', () => s.auth.register({ email: 'p@example.com', password: longText(73) }), /72/],
  ];
  for (const [what, run, limit] of cases) {
    const error = await thrown(run);
    assert.equal(error.status, 400, what);
    assert.match(error.message, limit, what);
  }
});

test('AC-63 text exactly at its limit is accepted', async () => {
  const { s, alice } = await setup();
  const club = await s.clubs.createClub(alice.id, { name: longText(100), description: longText(1000), capacity: 3 });
  assert.equal(club.name.length, 100);
  await s.meetings.createMeeting(alice.id, club.id, { startsAt: inAYear(0.1), placeOrLink: longText(200), topic: longText(200), questions: [longText(300)] });
  await s.auth.register({ email: 'ok@example.com', password: longText(72), displayName: longText(60) });
});

test('AC-64 an e-mail must look like name@domain.tld, and a display name must be text', async () => {
  const { s } = await setup();
  for (const email of ['@', 'a@b', 'a b@example.com', 'a@@example.com', '@example.com', 'a@.com']) {
    assert.equal((await thrown(() => s.auth.register({ email, password: 'password-1' }))).status, 400, email);
  }
  const bad = await thrown(() => s.auth.register({ email: 'num@example.com', password: 'password-1', displayName: 5 }));
  assert.equal(bad.status, 400);
  assert.match(bad.message, /Display name/);
  const user = await s.auth.register({ email: 'fine@example.com', password: 'password-1' });
  assert.equal(user.displayName, 'fine');
});

test('AC-65 two registrations with the same e-mail at the same moment give one account and one 409', async () => {
  const { s, db } = await setup();
  const results = await Promise.allSettled([
    s.auth.register({ email: 'twin@example.com', password: 'password-1' }),
    s.auth.register({ email: 'twin@example.com', password: 'password-1' }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.equal(results.find((r) => r.status === 'rejected').reason.status, 409);
  assert.equal((await db.get("SELECT COUNT(*) AS n FROM users WHERE email = 'twin@example.com'")).n, 1);
});

test('AC-65 a database failure that is not a duplicate is not turned into a 409', async () => {
  const { db } = await setup();
  const broken = { ...db, get: (sql, params) => (sql.startsWith('INSERT INTO users') ? Promise.reject(new Error('disk full')) : db.get(sql, params)) };
  const s = createServices({ db: broken, hasher: fakeHasher, now: () => NOW });
  await assert.rejects(s.auth.register({ email: 'x@example.com', password: 'password-1' }), /disk full/);
});

test('AC-65 both SQLite and PostgreSQL duplicate-key errors are recognised, and nothing else is', () => {
  assert.equal(isUniqueViolation(new Error('UNIQUE constraint failed: users.email')), true);
  assert.equal(isUniqueViolation(Object.assign(new Error('duplicate key value'), { code: '23505' })), true);
  assert.equal(isUniqueViolation(new Error('disk full')), false);
  assert.equal(isUniqueViolation(undefined), false);
});

test('AC-66 a meeting more than two years ahead is refused, on create and on edit; a date a year ahead is fine', async () => {
  const { s, alice } = await setup();
  const club = await s.clubs.createClub(alice.id, { name: 'Dates', capacity: 3 });
  const meeting = (startsAt) => ({ startsAt, placeOrLink: 'Library', topic: 'Ch 1' });
  const error = await thrown(() => s.meetings.createMeeting(alice.id, club.id, meeting('9999-01-01T10:00:00Z')));
  assert.equal(error.status, 400);
  assert.match(error.message, /two years/);
  const ok = await s.meetings.createMeeting(alice.id, club.id, meeting(inAYear(1)));
  assert.equal((await thrown(() => s.meetings.updateMeeting(alice.id, ok.id, meeting(inAYear(3))))).status, 400);
});

test('AC-67 an id larger than a database integer is refused as not valid, over HTTP and in an MCP tool', async () => {
  assert.equal(idParam('2147483647'), 2147483647);
  assert.throws(() => idParam('2147483648'), (e) => e.status === 400);
  assert.throws(() => idParam('99999999999999999999'), (e) => e.status === 400);

  const { s, bob } = await setup();
  const tools = createProjectTools({ services: s, authenticate: async () => bob.id });
  const join = tools.find((t) => t.name === 'join_club');
  assert.equal((await thrown(() => join.handler({ clubId: 2147483648 }))).status, 400);
});

test('AC-86 one rule says what a valid id is: a whole number from 1 to 2147483647', () => {
  const { isValidId } = require('../src/services/validate');
  assert.equal(typeof isValidId, 'function');
  for (const good of [1, 42, 2147483647]) assert.equal(isValidId(good), true, String(good));
  for (const bad of [0, -1, 1.5, 2147483648, NaN, Infinity, '3', null, undefined, {}]) assert.equal(isValidId(bad), false, String(bad));
});
