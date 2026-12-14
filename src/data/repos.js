'use strict';

// The only place SQL lives. Each function takes the db handle (or a transaction) first and is
// asynchronous. The SQL is written to run on both SQLite and PostgreSQL: `?` placeholders,
// RETURNING for new ids, and CAST for counts (PostgreSQL would otherwise return them as text).

const users = {
  findByEmail: (db, email) => db.get('SELECT * FROM users WHERE email = ?', [email]),
  findById: (db, id) => db.get('SELECT * FROM users WHERE id = ?', [id]),
  insert: async (db, { email, passwordHash, displayName }) =>
    (await db.get('INSERT INTO users (email, password_hash, display_name) VALUES (?, ?, ?) RETURNING id', [email, passwordHash, displayName])).id,
  findIdentity: (db, provider, subject) =>
    db.get('SELECT * FROM auth_identities WHERE provider = ? AND provider_subject = ?', [provider, subject]),
  insertIdentity: (db, userId, provider, subject) =>
    db.run('INSERT INTO auth_identities (user_id, provider, provider_subject) VALUES (?, ?, ?)', [userId, provider, subject]),
  // Writes only the fields that are present. The column names come from this fixed map, never from the request.
  updateProfile: (db, id, fields) => {
    const columns = { displayName: 'display_name', avatarIcon: 'avatar_icon', avatarColor: 'avatar_color' };
    const keys = Object.keys(columns).filter((key) => key in fields);
    if (keys.length === 0) return undefined;
    return db.run(`UPDATE users SET ${keys.map((key) => `${columns[key]} = ?`).join(', ')} WHERE id = ?`, [...keys.map((key) => fields[key]), id]);
  },
  setPasswordHash: (db, id, passwordHash) => db.run('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, id]),
  identityProviders: async (db, userId) =>
    (await db.all('SELECT provider FROM auth_identities WHERE user_id = ? ORDER BY provider', [userId])).map((row) => row.provider),
};

const tokens = {
  insert: (db, { tokenHash, userId, expiresAt }) =>
    db.run('INSERT INTO session_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)', [tokenHash, userId, expiresAt]),
  findByHash: (db, tokenHash) => db.get('SELECT * FROM session_tokens WHERE token_hash = ?', [tokenHash]),
  removeAllOf: (db, userId) => db.run('DELETE FROM session_tokens WHERE user_id = ?', [userId]),
};

const books = {
  findById: (db, id) => db.get('SELECT * FROM books WHERE id = ?', [id]),
  insert: async (db, { title, author, createdBy }) =>
    (await db.get('INSERT INTO books (title, author, created_by) VALUES (?, ?, ?) RETURNING id', [title, author, createdBy])).id,
};

// Every club read carries its current book, its host's name and how many members it has,
// so screens need no second request.
const CLUB_SELECT = `SELECT c.*, b.title AS book_title, b.author AS book_author, u.display_name AS host_name,
         u.avatar_icon AS host_avatar_icon, u.avatar_color AS host_avatar_color,
         (SELECT CAST(COUNT(*) AS INTEGER) FROM club_memberships m WHERE m.club_id = c.id) AS member_count
    FROM clubs c
    LEFT JOIN books b ON b.id = c.current_book_id
    JOIN users u ON u.id = c.host_id`;

const clubs = {
  findById: (db, id) => db.get(`${CLUB_SELECT} WHERE c.id = ?`, [id]),
  // Joining reads the club and then writes a membership. On PostgreSQL the row is locked until the
  // transaction ends, so two people cannot both take the last place. On SQLite one transaction at a
  // time already runs (see db.js), so no lock clause exists or is needed.
  findByIdForUpdate: (db, id) =>
    db.get(`${CLUB_SELECT} WHERE c.id = ?${db.dialect === 'postgres' ? ' FOR UPDATE OF c' : ''}`, [id]),
  insert: async (db, { hostId, currentBookId, name, description, capacity }) =>
    (await db.get(
      'INSERT INTO clubs (host_id, current_book_id, name, description, capacity) VALUES (?, ?, ?, ?, ?) RETURNING id',
      [hostId, currentBookId, name, description, capacity],
    )).id,
  update: (db, id, { currentBookId, name, description, capacity }) =>
    db.run('UPDATE clubs SET current_book_id = ?, name = ?, description = ?, capacity = ? WHERE id = ?', [currentBookId, name, description, capacity, id]),
  remove: (db, id) => db.run('DELETE FROM clubs WHERE id = ?', [id]),
  listOpen: (db) => db.all(`SELECT * FROM (${CLUB_SELECT}) s WHERE s.member_count < s.capacity ORDER BY s.id`),
  listHostedBy: (db, hostId) => db.all(`${CLUB_SELECT} WHERE c.host_id = ? ORDER BY c.id`, [hostId]),
};

const memberships = {
  count: async (db, clubId) => (await db.get('SELECT CAST(COUNT(*) AS INTEGER) AS n FROM club_memberships WHERE club_id = ?', [clubId])).n,
  exists: async (db, userId, clubId) =>
    Boolean(await db.get('SELECT 1 AS x FROM club_memberships WHERE user_id = ? AND club_id = ?', [userId, clubId])),
  insert: (db, userId, clubId) => db.run('INSERT INTO club_memberships (user_id, club_id) VALUES (?, ?)', [userId, clubId]),
  remove: (db, userId, clubId) => db.run('DELETE FROM club_memberships WHERE user_id = ? AND club_id = ?', [userId, clubId]),
  clubsForUser: (db, userId) =>
    db.all(`SELECT s.* FROM (${CLUB_SELECT}) s JOIN club_memberships m ON m.club_id = s.id WHERE m.user_id = ? ORDER BY s.id`, [userId]),
};

const meetings = {
  findById: (db, id) => db.get('SELECT * FROM meetings WHERE id = ?', [id]),
  insert: async (db, { clubId, startsAt, placeOrLink, topic, questions, tags }) =>
    (await db.get(
      'INSERT INTO meetings (club_id, starts_at, place_or_link, topic, questions, tags) VALUES (?, ?, ?, ?, ?, ?) RETURNING id',
      [clubId, startsAt, placeOrLink, topic, JSON.stringify(questions), JSON.stringify(tags)],
    )).id,
  update: (db, id, { startsAt, placeOrLink, topic, questions, tags }) =>
    db.run('UPDATE meetings SET starts_at = ?, place_or_link = ?, topic = ?, questions = ?, tags = ? WHERE id = ?',
      [startsAt, placeOrLink, topic, JSON.stringify(questions), JSON.stringify(tags), id]),
  remove: (db, id) => db.run('DELETE FROM meetings WHERE id = ?', [id]),
  listForClub: (db, clubId) => db.all('SELECT * FROM meetings WHERE club_id = ? ORDER BY starts_at', [clubId]),
  listUpcomingForUser: (db, userId, nowIso) =>
    db.all(
      `SELECT mt.* FROM meetings mt
         JOIN club_memberships m ON m.club_id = mt.club_id
        WHERE m.user_id = ? AND mt.starts_at > ?
        ORDER BY mt.starts_at`,
      [userId, nowIso],
    ),
  // Every meeting, past and future, of the clubs this user hosts or has joined, for the calendar.
  listCalendar: (db, userId) =>
    db.all(
      `SELECT mt.*, c.name AS club_name,
              CASE WHEN c.host_id = ? THEN 'host' ELSE 'member' END AS role
         FROM meetings mt JOIN clubs c ON c.id = mt.club_id
        WHERE c.host_id = ?
           OR EXISTS (SELECT 1 FROM club_memberships m WHERE m.club_id = c.id AND m.user_id = ?)
        ORDER BY mt.starts_at, mt.id`,
      [userId, userId, userId],
    ),
};

// Browser sessions (see infra/sessionStore.js).
const sessions = {
  find: (db, sid) => db.get('SELECT data, expires_at FROM sessions WHERE sid = ?', [sid]),
  save: (db, sid, data, expiresAt) =>
    db.run(
      `INSERT INTO sessions (sid, data, expires_at) VALUES (?, ?, ?)
       ON CONFLICT (sid) DO UPDATE SET data = EXCLUDED.data, expires_at = EXCLUDED.expires_at`,
      [sid, data, expiresAt],
    ),
  touch: (db, sid, expiresAt) => db.run('UPDATE sessions SET expires_at = ? WHERE sid = ?', [expiresAt, sid]),
  remove: (db, sid) => db.run('DELETE FROM sessions WHERE sid = ?', [sid]),
  removeExpired: (db, nowIso) => db.run('DELETE FROM sessions WHERE expires_at < ?', [nowIso]),
  // The user id lives inside the stored data, not in its own column, so the rows are read and matched
  // here. That is fine at this size; a user_id column (a new migration) would make it one query.
  removeOthersOf: async (db, userId, keepSid) => {
    const rows = await db.all('SELECT sid, data FROM sessions');
    const mine = rows.filter((row) => {
      if (row.sid === keepSid) return false;
      try { return String(JSON.parse(row.data).userId) === String(userId); } catch { return false; }
    });
    for (const row of mine) await db.run('DELETE FROM sessions WHERE sid = ?', [row.sid]);
  },
};

// The cheapest question a database can answer: used by /health to see that it is reachable.
const health = {
  ping: async (db) => db.get('SELECT 1 AS ok'),
};

module.exports = { users, tokens, books, clubs, memberships, meetings, sessions, health };
