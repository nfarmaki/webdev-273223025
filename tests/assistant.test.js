'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, thrown } = require('./helpers');
const discussionAssistant = require('../src/services/discussionAssistant');
const { createServices } = require('../src/services');
const { openDb } = require('../src/data/db');
const { fakeHasher } = require('./helpers');

const GOOD = { questions: ['Who is most to blame?', 'What did the ending change for you?', 'Is the narrator reliable?'], tags: ['themes', 'ethics'] };
const NOTES = 'Chapter 4: the family argues about the inheritance and a secret letter appears.';
const MANUAL = { source: 'manual', questions: [], tags: [], message: 'Suggestions are unavailable. Write the questions yourself.' };

// A fake model: it records every call and answers however the test tells it to.
function fakeClient(answer) {
  const calls = [];
  return {
    calls,
    generate: async (input) => {
      calls.push(input);
      return typeof answer === 'function' ? answer(input) : answer;
    },
  };
}

function logs() {
  const lines = [];
  return { lines, info: (line) => lines.push(line), error: (line) => lines.push(line) };
}

async function withClub(client, extra = {}) {
  const ctx = await setup();
  const club = await ctx.s.clubs.createClub(ctx.alice.id, { name: 'Test club', capacity: 5 });
  const logger = logs();
  const assistant = discussionAssistant({ clubs: ctx.s.clubs, client, logger, ...extra });
  return { ...ctx, club, assistant, logger };
}

test('AC-19 a valid answer from the fake client becomes a draft marked as coming from the model', async () => {
  const client = fakeClient(GOOD);
  const { assistant, alice, club } = await withClub(client);
  const draft = await assistant.suggest(alice.id, club.id, NOTES);
  assert.deepEqual(draft, { source: 'model', ...GOOD });
  assert.equal(client.calls.length, 1);
  assert.deepEqual(client.calls[0].notes, NOTES);
});

test('AC-19 the answer may arrive as a JSON string; questions are trimmed and tags de-duplicated; tags may be absent', async () => {
  const text = JSON.stringify({ questions: ['  One?  ', 'Two?', 'Three?'], tags: ['plot', 'plot'] });
  const a = await withClub(fakeClient(text));
  assert.deepEqual(await a.assistant.suggest(a.alice.id, a.club.id, NOTES), { source: 'model', questions: ['One?', 'Two?', 'Three?'], tags: ['plot'] });
  const b = await withClub(fakeClient({ questions: ['One?', 'Two?', 'Three?'] }));
  assert.deepEqual((await b.assistant.suggest(b.alice.id, b.club.id, NOTES)).tags, []);
});

test('AC-20 wrong question counts, empty, non-string or over-long questions, and non-JSON answers fall back to manual', async () => {
  const bad = [
    { questions: ['One?', 'Two?'], tags: [] },
    { questions: ['One?', 'Two?', 'Three?', 'Four?'], tags: [] },
    { questions: ['One?', ' ', 'Three?'], tags: [] },
    { questions: ['One?', 7, 'Three?'], tags: [] },
    { questions: ['One?', 'Two?', 'x'.repeat(201)], tags: [] },
    { questions: 'not a list', tags: [] },
    'this is not JSON',
    null,
    {},
  ];
  for (const answer of bad) {
    const { assistant, alice, club } = await withClub(fakeClient(answer));
    assert.deepEqual(await assistant.suggest(alice.id, club.id, NOTES), MANUAL, JSON.stringify(answer));
  }
});

test('AC-21 a tag outside the fixed list, more than two tags, or tags that are not a list fall back to manual', async () => {
  const q = ['One?', 'Two?', 'Three?'];
  for (const tags of [['not-a-real-tag'], ['themes', 'plot', 'setting'], 'themes']) {
    const { assistant, alice, club } = await withClub(fakeClient({ questions: q, tags }));
    assert.deepEqual(await assistant.suggest(alice.id, club.id, NOTES), MANUAL, JSON.stringify(tags));
  }
});

test('AC-22 a provider error, a 429 and a client that is too slow all return the manual fallback without throwing', async () => {
  const errors = [
    () => { throw new Error('boom'); },
    () => { throw Object.assign(new Error('rate limited'), { code: 'http-429' }); },
  ];
  for (const fail of errors) {
    const { assistant, alice, club } = await withClub(fakeClient(fail));
    assert.deepEqual(await assistant.suggest(alice.id, club.id, NOTES), MANUAL);
  }
  const slow = fakeClient(() => new Promise((resolve) => setTimeout(() => resolve(GOOD), 200)));
  const { assistant, alice, club, logger } = await withClub(slow, { timeoutMs: 20 });
  assert.deepEqual(await assistant.suggest(alice.id, club.id, NOTES), MANUAL);
  assert.match(logger.lines.at(-1), /outcome=timeout/);
});

test('AC-23 with no model client (no API key) the manual fallback is returned', async () => {
  const { assistant, alice, club, logger } = await withClub(null);
  assert.deepEqual(await assistant.suggest(alice.id, club.id, NOTES), MANUAL);
  assert.match(logger.lines[0], /outcome=no-key/);
});

test('AC-24 asking for a draft saves nothing: no meeting exists until the host saves one', async () => {
  const { db, assistant, alice, club } = await withClub(fakeClient(GOOD));
  await assistant.suggest(alice.id, club.id, NOTES);
  assert.equal((await db.get('SELECT COUNT(*) AS n FROM meetings')).n, 0);
});

test('AC-25 only the host can ask for a draft; others get 403, unknown clubs 404, and the model is never called', async () => {
  const client = fakeClient(GOOD);
  const { assistant, bob, club } = await withClub(client);
  assert.equal((await thrown(() => assistant.suggest(bob.id, club.id, NOTES))).status, 403);
  assert.equal((await thrown(() => assistant.suggest(bob.id, 999, NOTES))).status, 404);
  assert.equal(client.calls.length, 0);
});

test('AC-25 empty notes and notes over the length limit are rejected with 400 before the model is called', async () => {
  const client = fakeClient(GOOD);
  const { assistant, alice, club } = await withClub(client);
  assert.equal((await thrown(() => assistant.suggest(alice.id, club.id, '  '))).status, 400);
  assert.equal((await thrown(() => assistant.suggest(alice.id, club.id, undefined))).status, 400);
  assert.equal((await thrown(() => assistant.suggest(alice.id, club.id, 'x'.repeat(8001)))).status, 400);
  assert.equal(client.calls.length, 0);
});

test('AC-42 logs record only the outcome and duration, never the notes or the model\'s answer', async () => {
  const secretNotes = 'My private notes about Chapter 9 and my sister Marta.';
  const { assistant, alice, club, logger } = await withClub(fakeClient(GOOD));
  await assistant.suggest(alice.id, club.id, secretNotes);
  assert.equal(logger.lines.length, 1);
  assert.match(logger.lines[0], /^discussion assistant: outcome=ok ms=\d+$/);
  const everything = logger.lines.join('\n');
  assert.equal(everything.includes('Marta'), false);
  assert.equal(everything.includes('Who is most to blame'), false);
});

test('AC-19 createServices wires the assistant with whichever client and logger it is given, or the defaults', async () => {
  const wired = createServices({ db: await openDb(), hasher: fakeHasher, logger: logs(), modelClient: fakeClient(GOOD) });
  const host = await wired.auth.register({ email: 'h@example.com', password: 'password-1' });
  const club = await wired.clubs.createClub(host.id, { name: 'Wired', capacity: 2 });
  assert.equal((await wired.assistant.suggest(host.id, club.id, NOTES)).source, 'model');

  const defaults = createServices({ db: await openDb(), hasher: fakeHasher });
  assert.equal(typeof defaults.assistant.suggest, 'function');
});

test('AC-89 R4 one host can ask the model only a few times in ten minutes; then 429, the model is not called, and the limit is per person', async () => {
  let t = new Date('2026-12-01T10:00:00.000Z').getTime();
  const client = fakeClient(GOOD);
  const { assistant, alice, bob, club, s } = await withClub(client, { now: () => new Date(t), maxCalls: 3 });
  const bobClub = await s.clubs.createClub(bob.id, { name: 'Bob club', capacity: 5 });

  for (let i = 0; i < 3; i += 1) assert.equal((await assistant.suggest(alice.id, club.id, NOTES)).source, 'model');
  const refused = await thrown(() => assistant.suggest(alice.id, club.id, NOTES));
  assert.equal(refused.status, 429);
  assert.match(refused.message, /minutes|write the questions yourself/i);
  assert.equal(client.calls.length, 3, 'the fourth request must not reach the model');

  // Another host is not affected, and a refused request is not counted again.
  assert.equal((await assistant.suggest(bob.id, bobClub.id, NOTES)).source, 'model');

  // Ten minutes later the first call has left the window.
  t += 10 * 60 * 1000 + 1;
  assert.equal((await assistant.suggest(alice.id, club.id, NOTES)).source, 'model');
  assert.equal(client.calls.length, 5);
});
