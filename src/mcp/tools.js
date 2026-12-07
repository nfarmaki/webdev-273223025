'use strict';

const { badRequest } = require('../errors');
const { MAX_ID } = require('../constants');
const { isValidId } = require('../services/validate');

function clubIdArg(args) {
  if (!isValidId(args.clubId)) throw badRequest(`clubId must be a whole number from 1 to ${MAX_ID}.`);
  return args.clubId;
}

const noArguments = { type: 'object', properties: {} };
const clubIdArguments = {
  type: 'object',
  properties: { clubId: { type: 'integer', description: 'The id of the club, as shown by list_open_clubs or my_clubs' } },
  required: ['clubId'],
};

// Every tool does exactly what its HTTP route does: authenticate as the token's user, then call the
// same service function. No tool writes its own query, so no rule can be skipped by using MCP.
// `authenticate` resolves to the id of the user the token belongs to, or rejects with a 401.
// Services are read at call time (services.x.y), never copied, so a test can watch the real call.
function createProjectTools({ services, authenticate }) {
  return [
    {
      name: 'list_open_clubs',
      description: 'List the book clubs that still have free places, with their current book, capacity and free places. Use it when asked which clubs can be joined.',
      inputSchema: noArguments,
      handler: async () => {
        await authenticate();
        return services.clubs.listOpenClubs();
      },
    },
    {
      name: 'my_clubs',
      description: 'List the book clubs the signed-in user has joined. Use it when asked which clubs the user belongs to.',
      inputSchema: noArguments,
      handler: async () => services.memberships.myClubs(await authenticate()),
    },
    {
      name: 'join_club',
      description: 'Join a book club by its id. Refused with a conflict error if the club is full or the user is already a member.',
      inputSchema: clubIdArguments,
      handler: async (args) => {
        const userId = await authenticate();
        return services.memberships.join(userId, clubIdArg(args));
      },
    },
    {
      name: 'leave_club',
      description: 'Leave a book club the signed-in user belongs to, by its id. Use it when the user wants to stop being a member.',
      inputSchema: clubIdArguments,
      handler: async (args) => {
        const userId = await authenticate();
        await services.memberships.leave(userId, clubIdArg(args));
        return 'You have left the club.';
      },
    },
    {
      name: 'upcoming_meetings',
      description: 'List upcoming discussion meetings for the clubs the signed-in user has joined, soonest first. Use it when asked what is coming up.',
      inputSchema: noArguments,
      handler: async () => services.meetings.listUpcomingForUser(await authenticate()),
    },
  ];
}

module.exports = { createProjectTools };
