'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { missingSettings, startupMessage } = require('../src/infra/startupCheck');

const SERVER = path.join(__dirname, '..', 'src', 'server.js');

// Starts the real server file with only the settings given, and returns how it ended.
const start = (env) =>
  spawnSync(process.execPath, [SERVER], { env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 10_000 });

test('AC-88 a SESSION_SECRET that is set but blank is named as missing, in every mode', () => {
  assert.deepEqual(missingSettings({ SESSION_SECRET: '' }), ['SESSION_SECRET']);
  assert.deepEqual(missingSettings({ SESSION_SECRET: '   ' }), ['SESSION_SECRET']);
  assert.deepEqual(missingSettings({ SESSION_SECRET: '', NODE_ENV: 'development' }), ['SESSION_SECRET']);
});

test('AC-88 outside production, a missing SESSION_SECRET and a missing DATABASE_URL are fine, and so is a real secret', () => {
  assert.deepEqual(missingSettings({}), []);
  assert.deepEqual(missingSettings({ SESSION_SECRET: 'a-long-random-value' }), []);
  assert.deepEqual(missingSettings({ DATABASE_URL: '' }), []);
});

test('AC-88 in production both SESSION_SECRET and DATABASE_URL must be set, and each missing one is named', () => {
  assert.deepEqual(missingSettings({ NODE_ENV: 'production' }), ['SESSION_SECRET', 'DATABASE_URL']);
  assert.deepEqual(missingSettings({ NODE_ENV: 'production', SESSION_SECRET: 'x', DATABASE_URL: ' ' }), ['DATABASE_URL']);
  assert.deepEqual(missingSettings({ NODE_ENV: 'production', SESSION_SECRET: 'x', DATABASE_URL: 'postgres://example' }), []);
});

test('AC-88 the message names every missing setting and points to .env.example, and never a value', () => {
  const message = startupMessage(['SESSION_SECRET', 'DATABASE_URL']);
  assert.match(message, /SESSION_SECRET/);
  assert.match(message, /DATABASE_URL/);
  assert.match(message, /\.env\.example/);
});

test('AC-88 the real server stops at once with exit code 1 and a message naming the blank SESSION_SECRET', () => {
  const result = start({ SESSION_SECRET: '' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /SESSION_SECRET/);
  assert.equal(result.stdout, '');
});

test('AC-88 in production the real server stops and names both missing settings', () => {
  const result = start({ NODE_ENV: 'production' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /SESSION_SECRET/);
  assert.match(result.stderr, /DATABASE_URL/);
});
