'use strict';

// Says whether the app can reach its database. The route turns `ok` into 200 or 503.
// Only a fixed sentence is logged: an error from the database driver can contain the connection string.
module.exports = ({ db, repos, logger = console }) => ({
  async check() {
    try {
      await repos.health.ping(db);
      return { ok: true, body: { status: 'ok', db: 'ok' } };
    } catch {
      logger.error('Health check: the database did not answer.');
      return { ok: false, body: { status: 'error', db: 'down' } };
    }
  },
});
