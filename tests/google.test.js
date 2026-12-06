'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Client, withServer } = require('./httpHelpers');
const { createGoogleClient } = require('../src/infra/googleClient');

// A stand-in for Google: the code in the callback decides who "Google" says the person is.
function fakeGoogle(profiles) {
  return {
    authUrl: (state) => `https://accounts.example/auth?state=${state}`,
    exchangeCode: async (code) => {
      if (!(code in profiles)) throw new Error('Google refused the code');
      return profiles[code];
    },
  };
}

const stateFrom = (location) => new URL(location).searchParams.get('state');

// Starts the flow like a browser would and returns the state Google would send back.
async function begin(client) {
  const res = await client.raw('/api/auth/google');
  assert.equal(res.status, 302);
  return stateFrom(res.location);
}

test('AC-3 signing in with Google as a verified e-mail joins the existing password account', () =>
  withServer(async (base) => {
    const first = new Client(base);
    const alice = (await first.signUp('alice')).body;

    const browser = new Client(base);
    const state = await begin(browser);
    const done = await browser.raw(`/api/auth/google/callback?code=good&state=${state}`);
    assert.equal(done.status, 302);
    assert.equal(done.location, '/');
    assert.equal((await browser.call('GET', '/api/me')).body.id, alice.id);

    // A second Google sign-in later reaches the same account again.
    const again = new Client(base);
    await again.raw(`/api/auth/google/callback?code=good&state=${await begin(again)}`);
    assert.equal((await again.call('GET', '/api/me')).body.id, alice.id);
  }, undefined, fakeGoogle({ good: { subject: 'g-1', email: 'Alice@example.com', emailVerified: true, displayName: 'Alice G' } })));

test('AC-3 a new person who signs in with Google gets an account that works without a password', () =>
  withServer(async (base) => {
    const browser = new Client(base);
    await browser.raw(`/api/auth/google/callback?code=new&state=${await begin(browser)}`);
    const me = await browser.call('GET', '/api/me');
    assert.equal(me.body.email, 'dora@example.com');
    const password = await new Client(base).call('POST', '/api/auth/login', { email: 'dora@example.com', password: 'anything-123' });
    assert.equal(password.status, 401);
  }, undefined, fakeGoogle({ new: { subject: 'g-2', email: 'dora@example.com', emailVerified: true, displayName: 'Dora' } })));

test('AC-4 an unverified Google e-mail is refused with 403 and creates no session', () =>
  withServer(async (base) => {
    await new Client(base).signUp('alice');
    const browser = new Client(base);
    const res = await browser.raw(`/api/auth/google/callback?code=bad&state=${await begin(browser)}`);
    assert.equal(res.status, 403);
    assert.equal(res.body.error, 'The provider has not verified this e-mail address.');
    assert.equal((await browser.call('GET', '/api/me')).status, 401);
  }, undefined, fakeGoogle({ bad: { subject: 'g-evil', email: 'alice@example.com', emailVerified: false } })));

test('AC-40 a callback whose state does not match the session is refused with 400', () =>
  withServer(async (base) => {
    const browser = new Client(base);
    const realState = await begin(browser);
    const wrong = await browser.raw('/api/auth/google/callback?code=good&state=not-the-real-state');
    assert.equal(wrong.status, 400);
    assert.equal((await browser.call('GET', '/api/me')).status, 401);

    // The state is single-use: after a failed attempt even the real one no longer works.
    assert.equal((await browser.raw(`/api/auth/google/callback?code=good&state=${realState}`)).status, 400);

    // A callback in a browser that never started the flow has no state to match.
    const stranger = new Client(base);
    assert.equal((await stranger.raw('/api/auth/google/callback?code=good&state=abc')).status, 400);

    const noCode = new Client(base);
    const state = await begin(noCode);
    assert.equal((await noCode.raw(`/api/auth/google/callback?state=${state}`)).status, 400);
  }, undefined, fakeGoogle({ good: { subject: 'g-1', email: 'a@example.com', emailVerified: true } })));

test('AC-41 when Google fails the user gets a readable 502 and can still use a password', () =>
  withServer(async (base) => {
    const alice = new Client(base);
    await alice.signUp('alice');
    const browser = new Client(base);
    const res = await browser.raw(`/api/auth/google/callback?code=unknown&state=${await begin(browser)}`);
    assert.equal(res.status, 502);
    assert.match(res.body.error, /use your password/);
    const login = await new Client(base).call('POST', '/api/auth/login', { email: 'alice@example.com', password: 'password-1' });
    assert.equal(login.status, 200);
  }, undefined, fakeGoogle({})));

test('AC-41 with no Google credentials both Google routes answer 503 and passwords still work', () =>
  withServer(async (base) => {
    const c = new Client(base);
    const start = await c.raw('/api/auth/google');
    assert.equal(start.status, 503);
    assert.match(start.body.error, /Google sign-in is not set up/);
    assert.equal((await c.raw('/api/auth/google/callback?code=x&state=y')).status, 503);
    assert.equal((await c.signUp('alice')).status, 201);
  }));

test('AC-83 the callback hands Google the same PKCE verifier the sign-in started with', () => {
  const seen = {};
  const recording = {
    authUrl: (state, verifier) => { seen.start = verifier; return `https://accounts.example/auth?state=${state}`; },
    exchangeCode: async (code, verifier) => { seen.exchange = verifier; return { subject: 'g-1', email: 'a@example.com', emailVerified: true }; },
  };
  return withServer(async (base) => {
    const browser = new Client(base);
    const state = await begin(browser);
    assert.match(seen.start, /^[A-Za-z0-9_-]{43,128}$/);
    assert.equal((await browser.raw(`/api/auth/google/callback?code=good&state=${state}`)).status, 302);
    assert.equal(seen.exchange, seen.start);
  }, undefined, recording);
});

// ---- the Google client itself, with a fake fetch: Google is never called ----

const config = { clientId: 'client-123', clientSecret: 'shh', redirectUri: 'https://app.example/api/auth/google/callback' };
const NOW = Date.parse('2026-12-01T10:00:00Z');
const token = (claims) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
const goodClaims = { iss: 'https://accounts.google.com', aud: 'client-123', exp: NOW / 1000 + 600, sub: '42', email: 'a@example.com', email_verified: true, name: 'A' };
const answering = (status, body) => async () => ({ ok: status < 400, status, json: async () => body });
const client = (fetchImpl) => createGoogleClient({ ...config, fetchImpl, now: () => NOW });

test('AC-41 the Google client builds the sign-in address with the exact redirect address and the state', () => {
  const url = new URL(client(answering(200, {})).authUrl('abc123'));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('redirect_uri'), config.redirectUri);
  assert.equal(url.searchParams.get('state'), 'abc123');
  assert.equal(url.searchParams.get('client_id'), 'client-123');
  assert.equal(url.searchParams.get('scope'), 'openid email profile');
});

test('AC-41 the Google client turns a valid ID token into a profile and sends the secret only to the token endpoint', async () => {
  let sent;
  const fetchImpl = async (url, options) => {
    sent = { url, body: options.body.toString() };
    return { ok: true, status: 200, json: async () => ({ id_token: token(goodClaims) }) };
  };
  const profile = await client(fetchImpl).exchangeCode('the-code');
  assert.deepEqual(profile, { subject: '42', email: 'a@example.com', emailVerified: true, displayName: 'A' });
  assert.equal(sent.url, 'https://oauth2.googleapis.com/token');
  assert.match(sent.body, /code=the-code/);
  assert.match(sent.body, /client_secret=shh/);
});

test('AC-4 the Google client reads email_verified as false unless Google says true', async () => {
  const profile = (flag) => client(answering(200, { id_token: token({ ...goodClaims, email_verified: flag }) })).exchangeCode('c');
  assert.equal((await profile('true')).emailVerified, true);
  assert.equal((await profile(false)).emailVerified, false);
  assert.equal((await profile('false')).emailVerified, false);
  assert.equal((await profile(undefined)).emailVerified, false);
});

test('AC-41 the Google client rejects a bad answer: HTTP error, no token, wrong issuer, wrong audience, expired, missing identity', async () => {
  const cases = [
    answering(400, {}),
    answering(200, {}),
    answering(200, { id_token: token({ ...goodClaims, iss: 'https://evil.example' }) }),
    answering(200, { id_token: token({ ...goodClaims, aud: 'someone-else' }) }),
    answering(200, { id_token: token({ ...goodClaims, exp: NOW / 1000 - 1 }) }),
    answering(200, { id_token: token({ ...goodClaims, sub: undefined }) }),
    answering(200, { id_token: token({ ...goodClaims, email: undefined }) }),
    async () => { throw new Error('network down'); },
  ];
  for (const fetchImpl of cases) {
    await assert.rejects(() => client(fetchImpl).exchangeCode('c'));
  }
});

test('AC-41 the default Google client uses the real clock and fetch (nothing is called here)', () => {
  const c = createGoogleClient(config);
  assert.equal(typeof c.exchangeCode, 'function');
  assert.match(c.authUrl('s'), /^https:\/\/accounts\.google\.com\//);
});
