'use strict';

// Checked before anything else is loaded, so a missing setting stops the app at once with a clear sentence.
const { missingSettings, startupMessage } = require('./infra/startupCheck');

const missing = missingSettings(process.env);
if (missing.length > 0) {
  console.error(startupMessage(missing));
  process.exit(1);
}

const session = require('express-session');
const { connect } = require('./data/connect');
const { createServices } = require('./services');
const { createApp } = require('./app');
const hasher = require('./infra/bcryptHasher');
const { createGoogleClient } = require('./infra/googleClient');
const { createGeminiClient } = require('./infra/geminiClient');
const { createSessionStore } = require('./infra/sessionStore');

const production = process.env.NODE_ENV === 'production';
// In production the check above has already made sure a real secret exists.
const sessionSecret = process.env.SESSION_SECRET || 'dev-only-secret';

async function main() {
  // PostgreSQL when DATABASE_URL is set (the public deployment), otherwise a local SQLite file.
  const db = await connect();

  // The model feature is switched on only when a key exists; without one the app uses the manual fallback.
  const modelClient = process.env.GEMINI_API_KEY
    ? createGeminiClient({ apiKey: process.env.GEMINI_API_KEY, model: process.env.MODEL_NAME || undefined })
    : null;

  const services = createServices({ db, hasher, modelClient });
  const port = Number(process.env.PORT) || 3000;

  // Google sign-in is switched on only when both credentials exist. The redirect address must match
  // one registered in the Google console character for character.
  const baseUrl = (process.env.PUBLIC_BASE_URL || `http://localhost:${port}`).replace(/\/$/, '');
  const google =
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? createGoogleClient({
          clientId: process.env.GOOGLE_CLIENT_ID,
          clientSecret: process.env.GOOGLE_CLIENT_SECRET,
          redirectUri: `${baseUrl}/api/auth/google/callback`,
        })
      : null;

  const sessionStore = createSessionStore({ db, Store: session.Store });
  const app = createApp({ services, sessionSecret, sessionStore, secureCookies: production, google });

  app.listen(port, () => console.log(`Book Club Manager listening on port ${port}`));
}

main().catch((error) => {
  console.error(`The app could not start: ${error.message}`);
  process.exit(1);
});
