'use strict';

const express = require('express');
const { requireAuth, startSession, endSession } = require('./http');

module.exports = function authRoutes({ auth, profile }) {
  const router = express.Router();

  router.post('/auth/register', async (req, res) => {
    const user = await auth.register(req.body ?? {});
    await startSession(req, user.id);
    res.status(201).json(user);
  });

  router.post('/auth/login', async (req, res) => {
    const user = await auth.login(req.body ?? {}, { address: req.ip });
    await startSession(req, user.id);
    res.json(user);
  });

  router.post('/auth/logout', async (req, res) => {
    await endSession(req);
    res.clearCookie('connect.sid');
    res.status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
    res.json(await auth.getUser(req.userId));
  });

  // Name and avatar. The service refuses anything else, the e-mail included.
  router.patch('/me', requireAuth, async (req, res) => {
    res.json(await profile.update(req.userId, req.body));
  });

  router.post('/me/password', requireAuth, async (req, res) => {
    await profile.changePassword(req.userId, req.body, { address: req.ip, keepSessionId: req.sessionID });
    res.status(204).end();
  });

  // A token for the MCP server (or another client). It is returned once and acts as the signed-in user only.
  router.post('/me/tokens', requireAuth, async (req, res) => {
    res.status(201).json(await auth.createToken(req.userId));
  });

  return router;
};
