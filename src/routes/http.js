'use strict';

const { badRequest, unauthorized, AppError } = require('../errors');
const { isValidId } = require('../services/validate');

// Route helpers. Routes only translate HTTP to service calls: no rules and no SQL live here.

function requireAuth(req, res, next) {
  if (!req.session?.userId) throw unauthorized('Please sign in to continue.');
  req.userId = req.session.userId;
  next();
}

function idParam(value, name = 'id') {
  const id = Number(value);
  if (!isValidId(id)) throw badRequest(`The ${name} in the address is not valid.`);
  return id;
}

// A fresh session id on every sign-in, so a session id planted before login is useless afterwards.
function startSession(req, userId) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.userId = userId;
      return req.session.save((saveErr) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

function endSession(req) {
  return new Promise((resolve, reject) => req.session.destroy((err) => (err ? reject(err) : resolve())));
}

function saveSession(req) {
  return new Promise((resolve, reject) => req.session.save((err) => (err ? reject(err) : resolve())));
}

function apiNotFound(req, res) {
  res.status(404).json({ error: 'That address does not exist.' });
}

// Error responses are always JSON with a sentence a person can read, never a stack trace.
function errorHandler(logger) {
  // Express recognises an error handler by its four arguments, so `next` must stay.
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (err instanceof AppError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request body is not valid JSON.' });
    logger.error(`Unhandled error: ${err.message}`);
    return res.status(500).json({ error: 'Something went wrong on our side. Please try again.' });
  };
}

module.exports = { requireAuth, idParam, startSession, endSession, saveSession, apiNotFound, errorHandler };
