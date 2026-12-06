'use strict';

const crypto = require('node:crypto');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const TIMEOUT_MS = 8000;

// Reads the identity out of Google's ID token. The token arrives straight from Google's token
// endpoint over TLS, in answer to our own request, so the OpenID Connect spec lets us skip
// checking its signature; we still check who issued it, who it is for and that it has not expired.
function readIdToken(token, clientId, nowMs) {
  const payload = typeof token === 'string' ? token.split('.')[1] : undefined;
  if (!payload) throw new Error('Google returned no ID token.');
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  if (!ISSUERS.includes(claims.iss)) throw new Error('The ID token was not issued by Google.');
  if (claims.aud !== clientId) throw new Error('The ID token is for a different application.');
  if (!(claims.exp * 1000 > nowMs)) throw new Error('The ID token has expired.');
  if (!claims.sub || !claims.email) throw new Error('The ID token has no subject or e-mail.');
  return {
    subject: claims.sub,
    email: claims.email,
    // Google sends a boolean, but treat the string form the same way.
    emailVerified: claims.email_verified === true || claims.email_verified === 'true',
    displayName: claims.name,
  };
}

// PKCE (RFC 7636): the browser is sent only a fingerprint (the challenge) of a random secret (the
// verifier) that stays on our server. To trade the code for tokens we must show the verifier, so a
// stolen code is useless to anyone who did not start this sign-in.
const challengeFor = (verifier) => crypto.createHash('sha256').update(verifier).digest('base64url');

// Authorization-code flow. fetchImpl and now are injectable so tests never call Google.
function createGoogleClient({ clientId, clientSecret, redirectUri, fetchImpl = fetch, now = () => Date.now() }) {
  return {
    authUrl(state, codeVerifier) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        prompt: 'select_account',
      });
      if (codeVerifier) {
        params.set('code_challenge', challengeFor(codeVerifier));
        params.set('code_challenge_method', 'S256');
      }
      return `${AUTH_URL}?${params}`;
    },

    async exchangeCode(code, codeVerifier) {
      const form = new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      });
      if (codeVerifier) form.set('code_verifier', codeVerifier);
      const res = await fetchImpl(TOKEN_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: form,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`Google's token endpoint answered ${res.status}.`);
      const body = await res.json();
      return readIdToken(body.id_token, clientId, now());
    },
  };
}

module.exports = { createGoogleClient, readIdToken };
