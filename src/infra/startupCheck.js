'use strict';

const isBlank = (value) => typeof value !== 'string' || value.trim() === '';

// Names the settings the app cannot start without. Only names are ever returned, never values.
//  - SESSION_SECRET: in production it must be set. Elsewhere it may be left unset (the app then uses a
//    development secret), but a secret that is set and blank is a mistake, such as a copied .env.example.
//  - DATABASE_URL: required in production. Elsewhere it may be empty, and the app uses a local SQLite file.
function missingSettings(env) {
  const production = env.NODE_ENV === 'production';
  const missing = [];
  if (production ? isBlank(env.SESSION_SECRET) : env.SESSION_SECRET !== undefined && isBlank(env.SESSION_SECRET)) {
    missing.push('SESSION_SECRET');
  }
  if (production && isBlank(env.DATABASE_URL)) missing.push('DATABASE_URL');
  return missing;
}

const startupMessage = (missing) =>
  `The app cannot start: ${missing.join(' and ')} must be set. See .env.example for what each one is for.`;

module.exports = { missingSettings, startupMessage };
