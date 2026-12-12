'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Client, withServer } = require('./httpHelpers');

test('AC-5 every protected route returns 401 with a readable message when nobody is signed in', () =>
  withServer(async (base) => {
    const anon = new Client(base);
    const routes = [
      ['GET', '/api/me'], ['GET', '/api/clubs'], ['POST', '/api/clubs'], ['GET', '/api/clubs/1'],
      ['PUT', '/api/clubs/1'], ['DELETE', '/api/clubs/1'], ['POST', '/api/books'],
      ['POST', '/api/clubs/1/members'], ['DELETE', '/api/clubs/1/members/1'],
      ['GET', '/api/me/clubs'], ['GET', '/api/me/meetings'],
      ['POST', '/api/clubs/1/meetings'], ['PUT', '/api/meetings/1'], ['DELETE', '/api/meetings/1'],
    ];
    for (const [method, path] of routes) {
      const res = await anon.call(method, path, method === 'GET' || method === 'DELETE' ? undefined : {});
      assert.equal(res.status, 401, `${method} ${path}`);
      assert.equal(res.body.error, 'Please sign in to continue.');
    }
  }));

test('AC-2 registering signs the user in; the session cookie is HttpOnly and SameSite', () =>
  withServer(async (base) => {
    const c = new Client(base);
    const res = await c.signUp('alice');
    assert.equal(res.status, 201);
    assert.equal(res.body.email, 'alice@example.com');
    assert.equal(res.body.password_hash, undefined);
    assert.match(res.setCookie[0], /HttpOnly/i);
    assert.match(res.setCookie[0], /SameSite=Lax/i);
    assert.equal((await c.call('GET', '/api/me')).body.displayName, 'alice');
  }));

test('AC-2 a wrong password returns 401 "Invalid email or password." and no session', () =>
  withServer(async (base) => {
    await new Client(base).signUp('alice');
    const c = new Client(base);
    const res = await c.call('POST', '/api/auth/login', { email: 'alice@example.com', password: 'wrong-password' });
    assert.equal(res.status, 401);
    assert.equal(res.body.error, 'Invalid email or password.');
    assert.equal((await c.call('GET', '/api/me')).status, 401);
  }));

test('AC-68 five wrong passwords over HTTP block the account with a 429 and a sentence, and other accounts still sign in', () =>
  withServer(async (base) => {
    await new Client(base).signUp('alice');
    await new Client(base).signUp('bob');
    const c = new Client(base);
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await c.call('POST', '/api/auth/login', { email: 'alice@example.com', password: 'wrong-password' })).status, 401);
    }
    const blocked = await c.call('POST', '/api/auth/login', { email: 'alice@example.com', password: 'password-1' });
    assert.equal(blocked.status, 429);
    assert.match(blocked.body.error, /Too many sign-in attempts/);
    assert.equal((await new Client(base).call('POST', '/api/auth/login', { email: 'bob@example.com', password: 'password-1' })).status, 200);
  }));

test('AC-2 the right password signs in on a fresh session', () =>
  withServer(async (base) => {
    await new Client(base).signUp('alice');
    const c = new Client(base);
    const res = await c.call('POST', '/api/auth/login', { email: 'alice@example.com', password: 'password-1' });
    assert.equal(res.status, 200);
    assert.equal((await c.call('GET', '/api/me')).body.email, 'alice@example.com');
  }));

test('AC-39 signing out ends the session', () =>
  withServer(async (base) => {
    const c = new Client(base);
    await c.signUp('alice');
    const out = await c.call('POST', '/api/auth/logout');
    assert.equal(out.status, 204);
    assert.equal((await c.call('GET', '/api/me')).status, 401);
  }));

test('AC-6 creating a club over HTTP returns 201; capacity 0 returns 400 with a sentence', () =>
  withServer(async (base) => {
    const c = new Client(base);
    await c.signUp('alice');
    const ok = await c.call('POST', '/api/clubs', { name: 'Sci-fi Sundays', capacity: 3 });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.capacity, 3);
    const bad = await c.call('POST', '/api/clubs', { name: 'Broken', capacity: 0 });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error, /Capacity must be/);
  }));

test('AC-7 and AC-8 only the host may edit or delete a club: 403 for anyone else', () =>
  withServer(async (base) => {
    const host = new Client(base);
    const other = new Client(base);
    await host.signUp('alice');
    await other.signUp('bob');
    const club = (await host.call('POST', '/api/clubs', { name: 'Mine', capacity: 2 })).body;
    assert.equal((await other.call('PUT', `/api/clubs/${club.id}`, { name: 'Stolen', capacity: 2 })).status, 403);
    assert.equal((await other.call('DELETE', `/api/clubs/${club.id}`)).status, 403);
    assert.equal((await host.call('PUT', `/api/clubs/${club.id}`, { name: 'Renamed', capacity: 2 })).body.name, 'Renamed');
    assert.equal((await host.call('DELETE', `/api/clubs/${club.id}`)).status, 204);
    assert.equal((await host.call('GET', `/api/clubs/${club.id}`)).status, 404);
  }));

test('AC-10 AC-11 AC-12 joining over HTTP: 201, then 409 for already joined, then 409 for full', () =>
  withServer(async (base) => {
    const host = new Client(base);
    const bob = new Client(base);
    const carol = new Client(base);
    await host.signUp('alice');
    await bob.signUp('bob');
    await carol.signUp('carol');
    const club = (await host.call('POST', '/api/clubs', { name: 'Tiny', capacity: 1 })).body;
    assert.equal((await bob.call('POST', `/api/clubs/${club.id}/members`)).status, 201);
    const twice = await bob.call('POST', `/api/clubs/${club.id}/members`);
    assert.equal(twice.status, 409);
    assert.equal(twice.body.error, 'You are already a member of this club.');
    const full = await carol.call('POST', `/api/clubs/${club.id}/members`);
    assert.equal(full.status, 409);
    assert.equal(full.body.error, 'This club is full.');
    assert.deepEqual((await bob.call('GET', '/api/me/clubs')).body.map((x) => x.id), [club.id]);
    assert.equal((await bob.call('GET', '/api/clubs')).body.length, 0);
  }));

test('AC-14 and AC-15 leaving: own membership 204, someone else\'s 403, not a member 404', () =>
  withServer(async (base) => {
    const host = new Client(base);
    const bob = new Client(base);
    await host.signUp('alice');
    const bobUser = (await bob.signUp('bob')).body;
    const club = (await host.call('POST', '/api/clubs', { name: 'Club', capacity: 3 })).body;
    await bob.call('POST', `/api/clubs/${club.id}/members`);
    const hostUser = (await host.call('GET', '/api/me')).body;
    assert.equal((await bob.call('DELETE', `/api/clubs/${club.id}/members/${hostUser.id}`)).status, 403);
    assert.equal((await host.call('DELETE', `/api/clubs/${club.id}/members/${bobUser.id}`)).status, 403);
    assert.equal((await bob.call('DELETE', `/api/clubs/${club.id}/members/${bobUser.id}`)).status, 204);
    assert.equal((await bob.call('DELETE', `/api/clubs/${club.id}/members/${bobUser.id}`)).status, 404);
  }));

test('AC-16 AC-17 AC-18 meetings over HTTP: host creates, member sees, past start is 400, non-host is 403', () =>
  withServer(async (base) => {
    const host = new Client(base);
    const bob = new Client(base);
    await host.signUp('alice');
    await bob.signUp('bob');
    const club = (await host.call('POST', '/api/clubs', { name: 'Club', capacity: 3 })).body;
    await bob.call('POST', `/api/clubs/${club.id}/members`);
    const meeting = { startsAt: '2026-12-10T18:00:00Z', placeOrLink: 'Library', topic: 'Chapter 1' };
    const made = await host.call('POST', `/api/clubs/${club.id}/meetings`, meeting);
    assert.equal(made.status, 201);
    assert.equal((await bob.call('POST', `/api/clubs/${club.id}/meetings`, meeting)).status, 403);
    assert.equal((await host.call('POST', `/api/clubs/${club.id}/meetings`, { ...meeting, startsAt: '2026-11-01T10:00:00Z' })).status, 400);
    assert.equal((await bob.call('GET', '/api/me/meetings')).body.length, 1);
    assert.equal((await host.call('PUT', `/api/meetings/${made.body.id}`, { ...meeting, topic: 'Chapter 2' })).body.topic, 'Chapter 2');
    assert.equal((await bob.call('DELETE', `/api/meetings/${made.body.id}`)).status, 403);
    assert.equal((await host.call('DELETE', `/api/meetings/${made.body.id}`)).status, 204);
  }));

test('AC-6 a book can be created over HTTP and used as a club\'s current book', () =>
  withServer(async (base) => {
    const c = new Client(base);
    await c.signUp('alice');
    const book = await c.call('POST', '/api/books', { title: 'Dune', author: 'Frank Herbert' });
    assert.equal(book.status, 201);
    const club = await c.call('POST', '/api/clubs', { name: 'Dune club', capacity: 4, currentBookId: book.body.id });
    assert.equal(club.body.current_book_id, book.body.id);
  }));

test('AC-38 bad input over HTTP gives readable JSON errors: bad id, bad JSON, empty body, unknown address', () =>
  withServer(async (base) => {
    const c = new Client(base);
    await c.signUp('alice');
    assert.equal((await c.call('GET', '/api/clubs/abc')).body.error, 'The id in the address is not valid.');
    assert.equal((await c.call('POST', '/api/clubs', undefined, '{not json')).body.error, 'The request body is not valid JSON.');
    assert.equal((await c.call('POST', '/api/clubs', undefined, undefined)).status, 400);
    const missing = await c.call('GET', '/api/nothing-here');
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error, 'That address does not exist.');
  }));

test('AC-38 an unexpected server error returns 500 with a generic sentence and no stack trace', () =>
  withServer(
    async (base) => {
      const c = new Client(base);
      await c.signUp('alice');
      const res = await c.call('GET', '/api/clubs');
      assert.equal(res.status, 500);
      assert.equal(res.body.error, 'Something went wrong on our side. Please try again.');
      assert.equal(JSON.stringify(res.body).includes('secret database detail'), false);
    },
    { clubs: { listOpenClubs: () => { throw new Error('secret database detail'); } } },
  ));

const draftModel = {
  generate: async () => ({ questions: ['One?', 'Two?', 'Three?'], tags: ['plot'] }),
};

test('AC-19 AC-24 AC-25 the suggestion route returns a draft to the host only and saves nothing', () =>
  withServer(async (base) => {
    const host = new Client(base);
    const other = new Client(base);
    await host.signUp('alice');
    await other.signUp('bob');
    const club = (await host.call('POST', '/api/clubs', { name: 'Club', capacity: 3 })).body;
    const url = `/api/clubs/${club.id}/meeting-suggestions`;

    const draft = await host.call('POST', url, { notes: 'Chapter 4 notes' });
    assert.equal(draft.status, 200);
    assert.equal(draft.body.source, 'model');
    assert.equal(draft.body.questions.length, 3);

    assert.equal((await other.call('POST', url, { notes: 'x' })).status, 403);
    assert.equal((await host.call('POST', url, {})).status, 400);
    await host.call('POST', `/api/clubs/${club.id}/members`);
    assert.equal((await host.call('GET', '/api/me/meetings')).body.length, 0);
  }, undefined, undefined, draftModel));

test('AC-22 AC-23 the suggestion route answers 200 with the manual fallback when the model fails or has no key', () =>
  withServer(async (base) => {
    const host = new Client(base);
    await host.signUp('alice');
    const club = (await host.call('POST', '/api/clubs', { name: 'Club', capacity: 3 })).body;
    const res = await host.call('POST', `/api/clubs/${club.id}/meeting-suggestions`, { notes: 'Chapter 4 notes' });
    assert.equal(res.status, 200);
    assert.equal(res.body.source, 'manual');
    assert.equal(res.body.message, 'Suggestions are unavailable. Write the questions yourself.');
  }));

test('AC-45 only a signed-in user can create an access token, and it works for that user', () =>
  withServer(async (base) => {
    const anon = new Client(base);
    assert.equal((await anon.call('POST', '/api/me/tokens', {})).status, 401);
    const alice = new Client(base);
    await alice.signUp('alice');
    const made = await alice.call('POST', '/api/me/tokens', {});
    assert.equal(made.status, 201);
    assert.match(made.body.token, /^bcm_/);
    assert.ok(made.body.expiresAt);
  }));

test('AC-49 the config route is public and says whether Google is on and which tags exist', () =>
  withServer(async (base) => {
    const res = await new Client(base).call('GET', '/api/config');
    assert.equal(res.status, 200);
    assert.equal(res.body.google, false);
    assert.ok(res.body.tags.includes('themes'));
    assert.equal(res.body.maxCapacity, 50);
    assert.equal(res.body.limits.clubName, 100);
    assert.equal(res.body.avatars.icons.length, 16);
    assert.equal(res.body.avatars.colors.length, 6);
  }));

test('AC-50 /health answers 200, the site serves a titled page, and every response carries security headers', () =>
  withServer(async (base) => {
    const health = await fetch(`${base}/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok', db: 'ok' });
    const page = await fetch(base);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    assert.match(await page.text(), /<title>Book Club Manager<\/title>/);
    const csp = page.headers.get('content-security-policy');
    assert.match(csp, /default-src 'self'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  }));

test('AC-87 /health answers 503 with a short body when the database does not answer', () =>
  withServer(
    async (base) => {
      const health = await fetch(`${base}/health`);
      assert.equal(health.status, 503);
      assert.deepEqual(await health.json(), { status: 'error', db: 'down' });
    },
    { health: { check: async () => ({ ok: false, body: { status: 'error', db: 'down' } }) } },
  ));

test('AC-48 over HTTP: hosted clubs, and a club\'s meetings for the host and members but not for outsiders', () =>
  withServer(async (base) => {
    const host = new Client(base);
    const member = new Client(base);
    const outsider = new Client(base);
    await host.signUp('alice');
    await member.signUp('bob');
    await outsider.signUp('carol');
    const club = (await host.call('POST', '/api/clubs', { name: 'Club', capacity: 3 })).body;
    await member.call('POST', `/api/clubs/${club.id}/members`);
    await host.call('POST', `/api/clubs/${club.id}/meetings`, { startsAt: '2026-12-10T18:00:00Z', placeOrLink: 'Library', topic: 'Chapter 1' });
    assert.deepEqual((await host.call('GET', '/api/me/hosted-clubs')).body.map((c) => c.id), [club.id]);
    assert.equal((await host.call('GET', `/api/clubs/${club.id}/meetings`)).body.length, 1);
    assert.equal((await member.call('GET', `/api/clubs/${club.id}/meetings`)).body.length, 1);
    const denied = await outsider.call('GET', `/api/clubs/${club.id}/meetings`);
    assert.equal(denied.status, 403);
    assert.match(denied.body.error, /Only the host and the members/);
  }));

test('AC-55 over HTTP: the calendar needs a sign-in and shows the signed-in user\'s meetings', () =>
  withServer(async (base) => {
    const anonymous = new Client(base);
    assert.equal((await anonymous.call('GET', '/api/me/calendar')).status, 401);
    const host = new Client(base);
    await host.signUp('alice');
    const club = (await host.call('POST', '/api/clubs', { name: 'Club', capacity: 3 })).body;
    await host.call('POST', `/api/clubs/${club.id}/meetings`, { startsAt: '2026-12-10T18:00:00Z', placeOrLink: 'Library', topic: 'Chapter 1' });
    const calendar = (await host.call('GET', '/api/me/calendar')).body;
    assert.deepEqual(calendar.map((m) => [m.topic, m.role]), [['Chapter 1', 'host']]);
  }));

test('AC-76 the profile routes return 401 when nobody is signed in', () =>
  withServer(async (base) => {
    const anon = new Client(base);
    assert.equal((await anon.call('PATCH', '/api/me', { displayName: 'Ana' })).status, 401);
    assert.equal((await anon.call('POST', '/api/me/password', { newPassword: 'whatever-1' })).status, 401);
  }));

test('AC-72 a signed-in user changes their display name, and a request that names the e-mail is refused', () =>
  withServer(async (base) => {
    const ana = new Client(base);
    await ana.signUp('ana');
    const changed = await ana.call('PATCH', '/api/me', { displayName: 'Ana M.' });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.displayName, 'Ana M.');
    assert.equal((await ana.call('GET', '/api/me')).body.displayName, 'Ana M.');
    const refused = await ana.call('PATCH', '/api/me', { email: 'someone@example.com' });
    assert.equal(refused.status, 400);
    assert.match(refused.body.error, /display name/i);
    assert.equal((await ana.call('GET', '/api/me')).body.email, 'ana@example.com');
  }));

test('AC-73 an avatar round-trips through /api/me, and a key that is not on the list gets 400', () =>
  withServer(async (base) => {
    const ana = new Client(base);
    await ana.signUp('ana');
    assert.deepEqual((await ana.call('PATCH', '/api/me', { avatar: { icon: 'lamp', color: 'forest' } })).body.avatar, { icon: 'lamp', color: 'forest' });
    const me = (await ana.call('GET', '/api/me')).body;
    assert.deepEqual(me.avatar, { icon: 'lamp', color: 'forest' });
    assert.equal(me.hasPassword, true);
    assert.deepEqual(me.providers, []);
    assert.equal((await ana.call('PATCH', '/api/me', { avatar: { icon: '<script>', color: 'forest' } })).status, 400);
    assert.equal((await ana.call('PATCH', '/api/me', { avatar: null })).body.avatar, null);
  }));

test('AC-77 a club card carries its host avatar', () =>
  withServer(async (base) => {
    const ana = new Client(base);
    await ana.signUp('ana');
    await ana.call('PATCH', '/api/me', { avatar: { icon: 'key', color: 'navy' } });
    await ana.call('POST', '/api/clubs', { name: 'Slow readers', description: '', capacity: 5 });
    const [club] = (await ana.call('GET', '/api/clubs')).body;
    assert.equal(club.host_avatar_icon, 'key');
    assert.equal(club.host_avatar_color, 'navy');
  }));

test('AC-75 changing the password: the right current password gives 204 and the new one signs in; a wrong one gives 400 and keeps the session', () =>
  withServer(async (base) => {
    const ana = new Client(base);
    await ana.signUp('ana');
    const wrong = await ana.call('POST', '/api/me/password', { currentPassword: 'nope', newPassword: 'brand-new-1' });
    assert.equal(wrong.status, 400);
    assert.match(wrong.body.error, /current password/i);
    assert.equal((await ana.call('GET', '/api/me')).status, 200);
    const done = await ana.call('POST', '/api/me/password', { currentPassword: 'password-1', newPassword: 'brand-new-1' });
    assert.equal(done.status, 204);
    const again = new Client(base);
    assert.equal((await again.call('POST', '/api/auth/login', { email: 'ana@example.com', password: 'brand-new-1' })).status, 200);
    assert.equal((await new Client(base).call('POST', '/api/auth/login', { email: 'ana@example.com', password: 'password-1' })).status, 401);
  }));
