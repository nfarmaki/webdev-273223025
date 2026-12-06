'use strict';

const crypto = require('node:crypto');
const express = require('express');
const { AppError, badRequest } = require('../errors');
const { startSession, saveSession } = require('./http');

// Sign in with Google. `google` is null when the app has no Google credentials, and the app
// still works with passwords. All linking rules live in auth.signInWithProvider, not here.
module.exports = function googleRoutes({ google, auth }) {
  const router = express.Router();

  function requireConfigured() {
    if (!google) throw new AppError(503, 'Google sign-in is not set up on this server. Please use your password.');
  }

  router.get('/auth/google', async (req, res) => {
    requireConfigured();
    // A random value we can recognise when Google sends the user back: it ties the callback to this browser.
    const state = crypto.randomBytes(24).toString('hex');
    // PKCE: a second random secret that never leaves the server until we trade the code for tokens.
    const verifier = crypto.randomBytes(32).toString('base64url');
    req.session.oauthState = state;
    req.session.oauthVerifier = verifier;
    await saveSession(req);
    res.redirect(google.authUrl(state, verifier));
  });

  router.get('/auth/google/callback', async (req, res) => {
    requireConfigured();
    const expected = req.session.oauthState;
    const verifier = req.session.oauthVerifier;
    delete req.session.oauthState;
    delete req.session.oauthVerifier;
    const { code, state } = req.query;
    if (!expected || !verifier || typeof state !== 'string' || state !== expected || typeof code !== 'string') {
      throw badRequest('The Google sign-in could not be verified. Please try again.');
    }

    let profile;
    try {
      profile = await google.exchangeCode(code, verifier);
    } catch {
      throw new AppError(502, 'Google sign-in failed. Please try again, or use your password.');
    }

    const user = await auth.signInWithProvider({ provider: 'google', ...profile });
    await startSession(req, user.id);
    res.redirect('/');
  });

  return router;
};
