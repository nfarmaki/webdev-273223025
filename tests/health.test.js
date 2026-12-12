'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');
const repos = require('../src/data/repos');
const healthService = require('../src/services/health');

test('AC-87 the health check says ok when the database answers', async () => {
  const { s } = await setup();
  const result = await s.health.check();
  assert.equal(result.ok, true);
  assert.deepEqual(result.body, { status: 'ok', db: 'ok' });
});

test('AC-87 the health check says the database is down when it does not answer, logs one plain line and leaks nothing', async () => {
  const lines = [];
  const brokenDb = {
    get: async () => {
      throw new Error('connect ECONNREFUSED postgres://reader:hunter2@db.example.com/clubs');
    },
  };
  const health = healthService({ db: brokenDb, repos, logger: { error: (line) => lines.push(String(line)) } });
  const result = await health.check();
  assert.equal(result.ok, false);
  assert.deepEqual(result.body, { status: 'error', db: 'down' });
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /hunter2|postgres|ECONNREFUSED/);
});
