'use strict';

const repos = require('../data/repos');
const clubsService = require('./clubs');
const membershipsService = require('./memberships');
const meetingsService = require('./meetings');
const authService = require('./auth');
const profileService = require('./profile');
const discussionAssistantService = require('./discussionAssistant');
const healthService = require('./health');
const { createLoginLimiter } = require('../infra/loginLimiter');

// One place that wires the services. HTTP routes and MCP tools both receive the result of this,
// so they can only ever reach the data through the same rules.
function createServices({ db, hasher, modelClient = null, logger = console, now = () => new Date(), loginLimiter = createLoginLimiter({ now }) }) {
  const clubs = clubsService({ db, repos });
  const memberships = membershipsService({ db, repos, clubs });
  const meetings = meetingsService({ db, repos, clubs, now });
  const auth = authService({ db, repos, hasher, now, loginLimiter });
  const profile = profileService({ db, repos, hasher, loginLimiter });
  const assistant = discussionAssistantService({ clubs, client: modelClient, logger });
  const health = healthService({ db, repos, logger });
  return { clubs, memberships, meetings, auth, profile, assistant, health };
}

module.exports = { createServices };
