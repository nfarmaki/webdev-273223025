'use strict';

const path = require('node:path');
const express = require('express');
const session = require('express-session');
const authRoutes = require('./routes/auth');
const googleRoutes = require('./routes/google');
const configRoutes = require('./routes/config');
const clubRoutes = require('./routes/clubs');
const { apiNotFound, errorHandler } = require('./routes/http');

// Builds the Express app around ready-made services. Nothing here reads the environment,
// so tests can build an app with a fake clock, a fake hasher and a throwaway database.
function createApp({ services, sessionSecret, sessionStore, secureCookies = false, google = null, logger = console }) {
  const app = express();
  app.disable('x-powered-by');
  // On a host such as Render the app sits behind a proxy that ends HTTPS. Without this, Express thinks
  // every request is plain HTTP and never sets the secure session cookie.
  if (secureCookies) app.set('trust proxy', 1);

  // The page loads only its own scripts and styles; nothing from another site can run in it.
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });

  // The host checks this to see that the app is up (a free host may need a minute to wake).
  // 200 when the database answers, 503 when it does not.
  app.get('/health', async (req, res) => {
    const { ok, body } = await services.health.check();
    res.status(ok ? 200 : 503).json(body);
  });
  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use(express.json({ limit: '100kb' }));
  app.use(
    session({
      name: 'connect.sid',
      secret: sessionSecret,
      store: sessionStore, // undefined means express-session's in-memory store, which tests use
      resave: false,
      saveUninitialized: false,
      cookie: { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: 7 * 24 * 60 * 60 * 1000 },
    }),
  );

  app.use('/api', configRoutes({ google }), authRoutes(services), googleRoutes({ google, auth: services.auth }), clubRoutes(services), apiNotFound);
  app.use(errorHandler(logger));
  return app;
}

module.exports = { createApp };
