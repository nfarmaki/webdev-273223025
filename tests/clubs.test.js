'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, thrown, fakeHasher, NOW } = require('./helpers');
const { createServices } = require('../src/services');
const repos = require('../src/data/repos');
const clubsService = require('../src/services/clubs');
const membershipsService = require('../src/services/memberships');

const club = (over = {}) => ({ name: 'Sci-fi Sundays', description: 'Weekly sci-fi.', capacity: 3, ...over });

test('AC-6 a user creates a club and becomes its host', async () => {
  const { s, alice } = await setup();
  const created = await s.clubs.createClub(alice.id, club());
  assert.equal(created.host_id, alice.id);
  assert.equal(created.capacity, 3);
});

test('AC-6 capacity 0, a fraction, a non-number, an empty name and an unknown book are rejected with 400', async () => {
  const { s, alice } = await setup();
  for (const bad of [{ capacity: 0 }, { capacity: 2.5 }, { capacity: '3' }, { name: '  ' }, { currentBookId: 999 }]) {
    assert.equal((await thrown(() => s.clubs.createClub(alice.id, club(bad)))).status, 400, JSON.stringify(bad));
  }
});

test('AC-6 a member limit above 50 is rejected with 400 and a sentence naming the maximum, on create and on edit; 50 is accepted', async () => {
  const { s, alice, db } = await setup();
  const tooBig = await thrown(() => s.clubs.createClub(alice.id, club({ capacity: 51 })));
  assert.equal(tooBig.status, 400);
  assert.match(tooBig.message, /50/);
  assert.equal((await thrown(() => s.clubs.createClub(alice.id, club({ capacity: 1_000_000 })))).status, 400);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM clubs')).n, 0);

  const full = await s.clubs.createClub(alice.id, club({ capacity: 50 }));
  assert.equal(full.capacity, 50);
  assert.equal((await thrown(() => s.clubs.updateClub(alice.id, full.id, club({ capacity: 51 })))).status, 400);
  assert.equal((await s.clubs.getClub(full.id)).capacity, 50);
});

test('AC-6 a club can have a current book and an empty description', async () => {
  const { s, alice } = await setup();
  const book = await s.clubs.createBook(alice.id, { title: 'Dune', author: 'Frank Herbert' });
  const created = await s.clubs.createClub(alice.id, { name: 'Dune club', capacity: 5, currentBookId: book.id });
  assert.equal(created.current_book_id, book.id);
  assert.equal(created.description, '');
  assert.equal((await thrown(() => s.clubs.createBook(alice.id, { title: '', author: 'x' }))).status, 400);
});

test('AC-7 the host edits their club; another user gets 403 and the club is unchanged', async () => {
  const { s, alice, bob } = await setup();
  const created = await s.clubs.createClub(alice.id, club());
  const updated = await s.clubs.updateClub(alice.id, created.id, club({ name: 'Renamed', capacity: 4 }));
  assert.equal(updated.name, 'Renamed');
  assert.equal((await thrown(() => s.clubs.updateClub(bob.id, created.id, club({ name: 'Hijacked' })))).status, 403);
  assert.equal((await s.clubs.getClub(created.id)).name, 'Renamed');
  assert.equal((await thrown(() => s.clubs.updateClub(alice.id, 999, club()))).status, 404);
});

test('AC-8 the host deletes their club; another user gets 403 and the club still exists', async () => {
  const { s, alice, bob } = await setup();
  const created = await s.clubs.createClub(alice.id, club());
  assert.equal((await thrown(() => s.clubs.deleteClub(bob.id, created.id))).status, 403);
  assert.ok(await s.clubs.getClub(created.id));
  await s.clubs.deleteClub(alice.id, created.id);
  assert.equal((await thrown(() => s.clubs.getClub(created.id))).status, 404);
});

test('AC-8 deleting a club also removes its memberships and meetings', async () => {
  const { db, s, alice, bob } = await setup();
  const created = await s.clubs.createClub(alice.id, club());
  await s.memberships.join(bob.id, created.id);
  await s.meetings.createMeeting(alice.id, created.id, { startsAt: '2026-12-10T18:00:00Z', placeOrLink: 'Library', topic: 'Chapter 1' });
  await s.clubs.deleteClub(alice.id, created.id);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM club_memberships')).n, 0);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM meetings')).n, 0);
});

test('AC-9 the open-clubs list excludes full clubs and shows free places', async () => {
  const { s, alice, bob } = await setup();
  const open = await s.clubs.createClub(alice.id, club({ name: 'Open', capacity: 2 }));
  const full = await s.clubs.createClub(alice.id, club({ name: 'Full', capacity: 1 }));
  await s.memberships.join(bob.id, full.id);
  await s.memberships.join(bob.id, open.id);
  const list = await s.clubs.listOpenClubs();
  assert.deepEqual(list.map((c) => c.name), ['Open']);
  assert.equal(list[0].free_places, 1);
});

test('AC-36 lowering capacity below the current member count is refused with 409', async () => {
  const { s, alice, bob, carol } = await setup();
  const created = await s.clubs.createClub(alice.id, club({ capacity: 3 }));
  await s.memberships.join(bob.id, created.id);
  await s.memberships.join(carol.id, created.id);
  assert.equal((await thrown(() => s.clubs.updateClub(alice.id, created.id, club({ capacity: 1 })))).status, 409);
  assert.equal((await s.clubs.getClub(created.id)).capacity, 3);
  assert.equal((await s.clubs.updateClub(alice.id, created.id, club({ capacity: 2 }))).capacity, 2);
});

test('AC-9 a club read carries its current book and its member count', async () => {
  const { s, alice, bob } = await setup();
  const book = await s.clubs.createBook(alice.id, { title: 'Dune', author: 'Frank Herbert' });
  const created = await s.clubs.createClub(alice.id, club({ currentBookId: book.id, capacity: 4 }));
  await s.memberships.join(bob.id, created.id);
  const read = await s.clubs.getClub(created.id);
  assert.equal(read.book_title, 'Dune');
  assert.equal(read.book_author, 'Frank Herbert');
  assert.equal(read.member_count, 1);
  const open = (await s.clubs.listOpenClubs())[0];
  assert.equal(open.book_title, 'Dune');
  assert.equal((await s.memberships.myClubs(bob.id))[0].book_title, 'Dune');
  assert.equal((await s.memberships.myClubs(bob.id))[0].member_count, 1);
});

test('AC-48 a host sees every club they run, full ones included, and nobody else\'s', async () => {
  const { s, alice, bob } = await setup();
  const full = await s.clubs.createClub(alice.id, club({ name: 'Full', capacity: 1 }));
  await s.clubs.createClub(alice.id, club({ name: 'Roomy', capacity: 5 }));
  await s.clubs.createClub(bob.id, club({ name: 'Bob\'s' }));
  await s.memberships.join(bob.id, full.id);
  const hosted = await s.clubs.listHostedClubs(alice.id);
  assert.deepEqual(hosted.map((c) => c.name), ['Full', 'Roomy']);
  assert.deepEqual(hosted.map((c) => c.free_places), [0, 5]);
  assert.deepEqual((await s.clubs.listHostedClubs(bob.id)).map((c) => c.name), ['Bob\'s']);
});

test('AC-56 every club carries its host\'s display name', async () => {
  const { s, alice } = await setup();
  const club = await s.clubs.createClub(alice.id, { name: 'Named', capacity: 3 });
  assert.equal((await s.clubs.getClub(club.id)).host_name, 'Alice');
  assert.equal((await s.clubs.listOpenClubs())[0].host_name, 'Alice');
});

test('AC-77 every club read carries the host avatar, empty until the host picks one', async () => {
  const { s, db, alice } = await setup();
  const created = await s.clubs.createClub(alice.id, club());
  assert.equal((await s.clubs.getClub(created.id)).host_avatar_icon, null);
  await require('../src/data/repos').users.updateProfile(db, alice.id, { avatarIcon: 'quill', avatarColor: 'plum' });
  const [listed] = await s.clubs.listOpenClubs();
  assert.equal(listed.host_avatar_icon, 'quill');
  assert.equal(listed.host_avatar_color, 'plum');
  const [hosted] = await s.clubs.listHostedClubs(alice.id);
  assert.equal(hosted.host_avatar_color, 'plum');
});

test('AC-85 lowering the capacity while someone joins never leaves the club over capacity', async () => {
  const { db, alice, bob, carol } = await setup();
  let joining = null;
  // Right after the capacity check has counted the members, carol tries to join. Nothing else changes,
  // so this is the exact moment the old code was open to: it counted one member, carol joined, and the
  // capacity was then lowered to one anyway.
  const slowRepos = {
    ...repos,
    memberships: {
      ...repos.memberships,
      count: async (conn, clubId) => {
        const members = await repos.memberships.count(conn, clubId);
        if (!joining && members === 1) {
          joining = memberships.join(carol.id, clubId).then(() => 'joined', (error) => error.status);
          await new Promise((resolve) => setImmediate(resolve));
        }
        return members;
      },
    },
  };
  const clubs = clubsService({ db, repos: slowRepos });
  const memberships = membershipsService({ db, repos: slowRepos, clubs });

  const created = await clubs.createClub(alice.id, club({ capacity: 2 }));
  await memberships.join(bob.id, created.id);
  const change = await clubs.updateClub(alice.id, created.id, club({ capacity: 1 })).then(() => 'changed', (error) => error.status);
  await joining;

  const members = await repos.memberships.count(db, created.id);
  const capacity = (await repos.clubs.findById(db, created.id)).capacity;
  assert.ok(members <= capacity, `${members} members in a club with ${capacity} place(s) (capacity change: ${change}, join: ${await joining})`);
});

test('R3 a book id that is not a whole number is refused with 400 before the database is asked (PostgreSQL would fail on it)', async () => {
  const { db, alice } = await setup();
  // PostgreSQL refuses text where an integer is expected; SQLite does not. This stand-in behaves like PostgreSQL.
  const strictDb = {
    ...db,
    get: async (sql, params = []) => {
      if (/FROM books WHERE id/.test(sql) && !Number.isInteger(params[0])) throw new Error('invalid input syntax for type integer');
      return db.get(sql, params);
    },
  };
  const s = createServices({ db: strictDb, hasher: fakeHasher, now: () => NOW });
  for (const bad of ['abc', '1', 1.5, true, [], {}]) {
    assert.equal((await thrown(() => s.clubs.createClub(alice.id, club({ currentBookId: bad })))).status, 400, JSON.stringify(bad));
  }
});
