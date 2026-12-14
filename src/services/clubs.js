'use strict';

const { badRequest, forbidden, notFound, conflict } = require('../errors');
const { nonEmptyString, isValidId } = require('./validate');
const { MAX_CAPACITY, LIMITS } = require('../constants');

module.exports = function clubsService({ db, repos }) {
  async function parseClubInput(input) {
    const name = nonEmptyString(input.name, 'Club name', LIMITS.clubName);
    const description = typeof input.description === 'string' ? input.description.trim() : '';
    if (description.length > LIMITS.clubDescription) {
      throw badRequest(`Description must be at most ${LIMITS.clubDescription} characters.`);
    }
    if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > MAX_CAPACITY) {
      throw badRequest(`Capacity must be a whole number from 1 to ${MAX_CAPACITY}.`);
    }
    const currentBookId = input.currentBookId ?? null;
    // The id is checked before the database is asked: PostgreSQL fails on text where it expects a number.
    if (currentBookId !== null && (!isValidId(currentBookId) || !(await repos.books.findById(db, currentBookId)))) {
      throw badRequest('That book does not exist.');
    }
    return { name, description, capacity: input.capacity, currentBookId };
  }

  async function getClub(id) {
    const club = await repos.clubs.findById(db, id);
    if (!club) throw notFound('Club not found.');
    return club;
  }

  // The same read, but it locks the club's row until the transaction ends (PostgreSQL).
  async function getClubForUpdate(id, conn) {
    const club = await repos.clubs.findByIdForUpdate(conn, id);
    if (!club) throw notFound('Club not found.');
    return club;
  }

  // The ownership rule: every host-only action goes through here.
  async function getClubAsHost(actorId, id) {
    const club = await getClub(id);
    if (club.host_id !== actorId) throw forbidden('Only the host can change this club.');
    return club;
  }

  return {
    getClub,
    getClubForUpdate,
    getClubAsHost,

    async createBook(actorId, input) {
      const title = nonEmptyString(input.title, 'Book title', LIMITS.bookTitle);
      const author = nonEmptyString(input.author, 'Author', LIMITS.bookAuthor);
      const id = await repos.books.insert(db, { title, author, createdBy: actorId });
      return repos.books.findById(db, id);
    },

    async createClub(actorId, input) {
      const fields = await parseClubInput(input);
      const id = await repos.clubs.insert(db, { hostId: actorId, ...fields });
      return repos.clubs.findById(db, id);
    },

    async updateClub(actorId, id, input) {
      await getClubAsHost(actorId, id);
      const fields = await parseClubInput(input);
      // Counting the members and saving the new capacity happen in one transaction, with the club's
      // row locked, exactly like joining. Otherwise someone could join between the two steps and the
      // club would end up with more members than places.
      return db.transaction(async (tx) => {
        await getClubForUpdate(id, tx);
        if (fields.capacity < (await repos.memberships.count(tx, id))) {
          throw conflict('Capacity cannot be lower than the current number of members.');
        }
        await repos.clubs.update(tx, id, fields);
        return repos.clubs.findById(tx, id);
      });
    },

    async deleteClub(actorId, id) {
      await getClubAsHost(actorId, id);
      await repos.clubs.remove(db, id);
    },

    async listOpenClubs() {
      return (await repos.clubs.listOpen(db)).map((c) => ({ ...c, free_places: c.capacity - c.member_count }));
    },

    // The clubs a user runs, full ones included, so a host can always reach their own clubs.
    async listHostedClubs(actorId) {
      return (await repos.clubs.listHostedBy(db, actorId)).map((c) => ({ ...c, free_places: c.capacity - c.member_count }));
    },
  };
};
