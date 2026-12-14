'use strict';

const { badRequest, tooManyRequests } = require('../errors');
const { TAGS } = require('../constants');
const { nonEmptyString } = require('./validate');

const QUESTION_COUNT = 3;
const MAX_QUESTION_LENGTH = 200;
const MAX_TAGS = 2;
const MAX_NOTES_LENGTH = 8000;
const FALLBACK_MESSAGE = 'Suggestions are unavailable. Write the questions yourself.';

// Nothing the model says reaches a user until it passes this. A model will confidently return
// the wrong number of questions or a tag that does not exist, so we check instead of trusting.
function validateDraft(raw) {
  const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const questions = data?.questions;
  const tags = data?.tags ?? [];
  const questionsOk =
    Array.isArray(questions) &&
    questions.length === QUESTION_COUNT &&
    questions.every((q) => typeof q === 'string' && q.trim() !== '' && q.trim().length <= MAX_QUESTION_LENGTH);
  if (!questionsOk) throw new Error('Questions are not exactly three short, non-empty texts.');
  const tagsOk = Array.isArray(tags) && tags.length <= MAX_TAGS && tags.every((t) => TAGS.includes(t));
  if (!tagsOk) throw new Error('Tags are not at most two from the allowed list.');
  return { questions: questions.map((q) => q.trim()), tags: [...new Set(tags)] };
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('The model took too long.'), { code: 'timeout' })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

// The model call lives here, not in a route. `client` is injected (null when there is no key),
// so tests use a fake and the real provider is never called from a test.
module.exports = function discussionAssistantService({ clubs, client, timeoutMs = 8000, logger, now = () => new Date(), maxCalls = 10, windowMs = 10 * 60 * 1000 }) {
  // Each model call costs money and quota, so one host may make `maxCalls` in `windowMs`. The times live in
  // memory, which is right for one server (with several they would move into the database).
  const callTimes = new Map(); // user id -> times of recent model calls
  const recentCalls = (actorId) => {
    const t = now().getTime();
    const list = (callTimes.get(actorId) ?? []).filter((time) => t - time < windowMs);
    if (list.length) callTimes.set(actorId, list);
    else callTimes.delete(actorId);
    return list;
  };
  const fallback = () => ({ source: 'manual', questions: [], tags: [], message: FALLBACK_MESSAGE });

  return {
    // Returns a draft for the host to edit. It never saves anything: the host saves the meeting.
    async suggest(actorId, clubId, notes) {
      await clubs.getClubAsHost(actorId, clubId);
      const text = nonEmptyString(notes, 'Notes');
      if (text.length > MAX_NOTES_LENGTH) throw badRequest(`Notes are too long (at most ${MAX_NOTES_LENGTH} characters).`);
      if (!client) {
        logger.info('discussion assistant: outcome=no-key');
        return fallback();
      }

      const recent = recentCalls(actorId);
      if (recent.length >= maxCalls) {
        const minutes = Math.ceil((recent[0] + windowMs - now().getTime()) / 60000);
        logger.info('discussion assistant: outcome=rate-limited');
        throw tooManyRequests(`You have asked for suggestions many times in a row. Try again in ${minutes} min, or write the questions yourself.`);
      }
      callTimes.set(actorId, [...recent, now().getTime()]);

      const started = Date.now();
      let outcome = 'ok';
      let result;
      try {
        const raw = await withTimeout(Promise.resolve().then(() => client.generate({ notes: text, tags: TAGS })), timeoutMs);
        result = { source: 'model', ...validateDraft(raw) };
      } catch (error) {
        outcome = error.code ?? 'invalid-or-error';
        result = fallback();
      }
      // Only the outcome and the duration are logged, never the notes or the model's answer.
      logger.info(`discussion assistant: outcome=${outcome} ms=${Date.now() - started}`);
      return result;
    },
  };
};
