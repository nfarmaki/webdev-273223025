'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createGoogleClient } = require('../src/infra/googleClient');

// The example from RFC 7636, Appendix B: this verifier must give exactly this challenge.
const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

const config = { clientId: 'client-123', clientSecret: 'shh', redirectUri: 'https://app.example/api/auth/google/callback' };
const NOW = Date.parse('2026-12-01T10:00:00Z');
const claims = { iss: 'https://accounts.google.com', aud: 'client-123', exp: NOW / 1000 + 600, sub: '42', email: 'a@example.com', email_verified: true };
const idToken = `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;

test('AC-83 the sign-in address carries the PKCE challenge (S256) made from the verifier, never the verifier itself', () => {
  const url = new URL(createGoogleClient(config).authUrl('state-1', VERIFIER));
  assert.equal(url.searchParams.get('code_challenge'), CHALLENGE);
  assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
  assert.ok(!url.toString().includes(VERIFIER), 'the verifier must stay on the server until the token request');
});

test('AC-83 the token request sends the verifier, so Google can match it to the challenge', async () => {
  let body;
  const fetchImpl = async (url, options) => {
    body = new URLSearchParams(options.body.toString());
    return { ok: true, status: 200, json: async () => ({ id_token: idToken }) };
  };
  await createGoogleClient({ ...config, fetchImpl, now: () => NOW }).exchangeCode('the-code', VERIFIER);
  assert.equal(body.get('code_verifier'), VERIFIER);
  assert.equal(body.get('code'), 'the-code');
  assert.equal(body.get('client_secret'), 'shh');
});
