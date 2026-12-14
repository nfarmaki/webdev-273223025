# Book Club Manager

## Project option

Own topic: Book Club Manager (registered in My course as an own topic; approved).

Users are readers who join reading circles and hosts who run them. Any signed-in user can be both. Entities: `users`, `auth_identities`, `books`, `clubs`, `meetings`, `club_memberships`. The many-to-many relation is users ↔ clubs, stored in `club_memberships`.

## Goals

- A host creates a book club with a member capacity, assigns its current book, and schedules upcoming discussion meetings.
- A reader browses open clubs, joins one if a place is free, sees upcoming meetings for the clubs they joined, and leaves a club whenever they choose.
- A host can paste a book blurb or chapter notes and get draft discussion questions and theme tags from a model, then edit and confirm them before anything is saved.
- A signed-in user can sign in with a password or with Google and always reach the same account.
- An agent can do exactly what a signed-in user can do, through the project's own MCP server.

## Non-goals

- No chat, comments, ratings, reviews or recommendations.
- No payments, no e-mail or push notifications, no calendar export.
- No admin role: nobody can edit another host's club.
- No book catalogue import or cover images; books are typed in by hosts.
- No photo uploads and no e-mail changes on the profile page: an avatar is picked from a fixed set, and the e-mail stays as registered because it is what ties a Google account and a password to the same person.
- No native mobile app; only a responsive web interface.
- No real-time updates; users reload or re-open a screen to see changes.

## Constraints

- Node.js with Express for the REST API, plain HTML/CSS/JavaScript for the browser UI, SQLite for local development and PostgreSQL (Neon) for deployment. One public GitHub repository.
- Every schema change is a numbered migration in `migrations/`; applied migrations are never edited.
- Passwords are stored only as bcrypt hashes. Passwords, API keys, OAuth secrets and session tokens are never logged or committed.
- Server-managed sessions in HttpOnly cookies with SameSite and Secure settings.
- `routes/` hold HTTP only, `services/` hold rules, authorization and transactions, `data/` holds SQL. HTTP routes and MCP tools call the same service functions.
- Secrets live in environment variables (`.env.example` has placeholders only).
- Deployed at a public URL that works on the day of the defence. A free host may sleep, so the UI shows a loading state for slow first requests.
- Known limitation: local sign-up does not verify the e-mail address, so someone can register an address that is not theirs. When the real owner later signs in with Google and the address is verified, the identity links to that account, and the account's password, other browser sessions and MCP tokens are removed at that moment, so the first registrant is locked out (R2). The owner can set a new password on the profile page.

## Entities

- `users`: id, email (unique), password_hash (null for social-only accounts), display_name, avatar_icon and avatar_color (both null until the person picks an avatar), created_at.
- `auth_identities`: id, user_id, provider, provider_subject, unique on (provider, provider_subject).
- `books`: id, title, author, created_by (user id).
- `clubs`: id, host_id (user id), current_book_id, name, description, capacity (at least 1).
- `meetings`: id, club_id, starts_at, place_or_link, topic, questions (JSON list), tags (JSON list).
- `club_memberships`: user_id, club_id, joined_at; primary key (user_id, club_id).

## The model feature

- Model: Gemini through the Gemini API (`gemini-flash-lite-latest`, an alias for Google's current fast Flash-Lite model, text in, text out; it can be changed with the `MODEL_NAME` setting without touching code), called only by the server-side `discussionAssistant` service, never by a route handler.
- Why this model: it has a free tier, an account already exists from the course setup, and structured JSON output makes the result easy to validate. The feature only needs short text generation, so a small fast model is enough.
- Input: when scheduling a meeting the host selects **Suggest questions** and sends only the pasted blurb or notes plus the fixed tag list. No names, e-mails, ids or club data are sent.
- Output: exactly 3 discussion questions and up to 2 theme tags. The host sees them in editable fields and must click **Save meeting** before anything is stored.
- Validation before display: exactly 3 questions, each a non-empty trimmed string no longer than 200 characters; at most 2 tags, de-duplicated, each from the fixed list `characters, themes, plot, setting, writing-style, history, ethics, relationships`. Anything else counts as a failure.
- Timeout: the call is abandoned after 8 seconds.
- When it fails: if the key is missing, the call times out, the provider returns 429, 5xx or an error, or the output fails validation, the service returns a manual fallback. The UI shows **Suggestions are unavailable. Write the questions yourself.**, keeps the host's text, and the meeting can still be saved by hand.
- Testing: the service takes the model client as an argument; tests pass a fake client and never call the real model.
- The UI shows a working indicator while the model is running, labels the result as a suggestion, and shows a readable message when it failed.

### What data leaves the app

- Sent to the provider: the pasted blurb or notes text, and the fixed tag list inside the prompt.
- Not sent: e-mail addresses, names, user ids, club or membership data, passwords, session tokens.
- Logs record only the outcome and duration of a call, never the pasted text or the model output.
- Free-tier data handling by the provider has to be checked in its terms and noted here before the defence.

## Auth

- Local: sign-up and sign-in with e-mail and password; the password is stored as a bcrypt hash; a successful sign-in creates a server-side session.
- Provider: Google sign-in with the OpenID Connect authorization-code flow and a verified `state` value. The OAuth client stays in Testing mode. Provider sign-in is demonstrated on the stable deployed URL and every redirect URI is registered exactly.
- Linking: one person has one `users` row. A Google identity is stored in `auth_identities`. If the provider reports the e-mail as verified and a user with that address exists, the identity is linked to that user. If that user had a password, the password, the other sessions and the MCP tokens of the account are removed in the same step. If the e-mail is not verified, no link is made and sign-in is refused. Both ways end in the same kind of session.
- Profile: a signed-in person may change their own display name, avatar (an icon and a colour from fixed lists) and password, and nothing else. Changing a password needs the current one; an account made through Google has no password yet and may set a first one. Wrong current passwords are counted like failed sign-ins. Routes: `PATCH /api/me`, `POST /api/me/password`.
- Authorization lives in the service layer: only the host may edit or delete their club or manage its meetings; a user may only create or delete their own membership.

## MCP tools

The server grew out of Exercise 1: the protocol loop is the same, and the two Exercise 1 tools (`find_lecture`, `search_lectures`) are kept so the Exercise 1 check still passes. The five club tools below sit beside them. The server opens the same database and builds the same services as the web app. It acts as one user: the owner of the access token in `MCP_TOKEN`, an ordinary per-user token created in the app (`POST /api/me/tokens` while signed in), valid for 30 days and stored only as a hash. It checks the token on every call, so it can do exactly what that person may do and there is no admin path.

| Tool | What it does | Service function |
| --- | --- | --- |
| `find_lecture` | Return the title and topics of one course lecture by its number, 1 to 12. | none (Exercise 1, reads `lectures.json`) |
| `search_lectures` | Search course lectures by a keyword found in their titles or topics. | none (Exercise 1, reads `lectures.json`) |
| `list_open_clubs` | Lists clubs that still have free places, with current book, capacity and free places. | `clubs.listOpen` |
| `my_clubs` | Lists the clubs the signed-in user has joined. | `memberships.listForUser` |
| `join_club` | Joins a club by id; refused with a conflict if it is full or already joined. | `memberships.join` |
| `leave_club` | Leaves a club the signed-in user belongs to. | `memberships.leave` |
| `upcoming_meetings` | Lists upcoming meetings for the clubs the signed-in user has joined, soonest first. | `meetings.listUpcomingForUser` |

## UI

- Stack: responsive HTML, CSS and vanilla JavaScript modules served by Express (no build step, no inline styles or scripts, so the CSP stays strict), with colour, spacing, type and radius from one design-tokens file. Look: dark academia (walnut, parchment and brass, serif type, a coloured book spine on each club). Dark only, by decision (see `docs/UI.md`).
- Screens, at hash addresses: Sign in or create account (`#/login`), Open clubs (`#/clubs`), Club detail (`#/clubs/:id`: book, places left, meetings, join or leave), My shelf (`#/mine`, with the next meeting), Calendar (`#/calendar`, a month of meetings in my clubs), Clubs I host (`#/host`), Profile (`#/profile`: name, avatar, password, and the sign-in details), Create or manage a club with meetings and the model assist (`#/host/new`, `#/host/:id`).
- Every data screen has loading, empty, error and success states; errors are readable sentences.
- Works at 380, 768 and 1280 pixels wide without horizontal scrolling, and the main flow works by keyboard with a visible focus. Text contrast is at least 4.5:1, measured with a named tool recorded in `docs/UI.md`.

## Architecture

Request path: browser script → `routes/` (HTTP only) → `services/` (rules, authorization, transactions) → `data/` (SQL) → database. The MCP server is a second caller of the same services, and the model client is injected into `services/discussionAssistant`.

One request traced, "join a club" (`POST /api/clubs/7/members`):

1. `public/js/shared.js` calls `api('POST', '/clubs/7/members')`; the browser sends the session cookie.
2. `src/app.js` runs express-session, which loads the session from the `sessions` table (`src/infra/sessionStore.js`), and the JSON body parser.
3. `src/routes/clubs.js` runs `requireAuth` from `src/routes/http.js` (no session means 401), reads `req.userId` and the club id, and calls `memberships.join(userId, clubId)`. It holds no rules.
4. `src/services/memberships.js` opens `db.transaction`, reads the club with its row locked (`clubs.getClubForUpdate`), refuses a repeat join or a full club with 409, and inserts the membership. The primary key on (user_id, club_id) is the last defence against a double join.
5. `src/data/repos.js` is the only place with SQL; `src/data/db.js` or `pgDriver.js` runs it on SQLite locally or PostgreSQL in the deployment, numbering `?` into `$1, $2` for PostgreSQL.
6. A rule broken in step 4 is an `AppError` with a status; `errorHandler` in `src/routes/http.js` turns it into `{ "error": "..." }` and the screen shows that sentence. The MCP tool `join_club` calls the same `memberships.join` and reports the same message.

Every database call is asynchronous behind one small interface (`get`, `all`, `run`, `exec`, `transaction`), with a SQLite driver for local work and a PostgreSQL driver for the deployment; each dialect has its own numbered migrations, and `connect()` picks the driver from `DATABASE_URL`. Browser sessions are stored in the database, not in memory.

How each screen is drawn, and what the person sees while it waits:

| Screen | Drawn by | Why | While it waits |
| --- | --- | --- | --- |
| Sign in or create account (`#/login`) | the browser | one static page (`index.html`) is served and every screen is drawn by the modules in `public/js`; the server returns data, never page markup | nothing to wait for until the form is sent; then the answer or an error sentence appears beside the form |
| Open clubs (`#/clubs`) | the browser | the same `/api/clubs` data that the MCP tool for open clubs uses, so a screen and a tool cannot show different data and the server has no second copy of the list to keep in step | "Loading…" with a spinner, then the list, an empty message, or an error with Try again (AC-29) |
| Club detail (`#/clubs/:id`) | the browser | places left and the join button change after every click, so the screen is redrawn from fresh data without a page reload | "Loading…", then the club, or an error with Try again |
| My shelf (`#/mine`) | the browser | it shows three lists (clubs, next meeting, meetings) that load on their own, so one slow list does not hold back the others | each list shows its own "Loading…" |
| Calendar (`#/calendar`) | the browser | switching between the month grid and the list happens in the page without asking the server again | "Loading…", then the month grid or the list |
| Clubs I host (`#/host`) and Create or manage a club (`#/host/new`, `#/host/:id`) | the browser | the form keeps what the host typed when the model assist fails or a save is refused, which a full page reload would lose | "Loading…" for the lists; "Asking the model for questions…" while the assist runs, up to 8 seconds, then the draft or the manual fallback (AC-31) |
| Profile (`#/profile`) | the browser | name, avatar and password are saved separately, so each part shows its own result without redrawing the rest | "Loading…", then the form; each save shows its own sentence |

The cost of drawing everything in the browser is that nothing useful appears until the stylesheet, the twelve script modules and the first API answer have arrived. `READINESS.md` has the measured numbers.

## Acceptance criteria

### Accounts and sessions

- [AC-1] A user who registers with e-mail and password has a bcrypt hash stored and never the plain password.
- [AC-2] A correct e-mail and password creates a session; a wrong password returns 401 and no session.
- [AC-3] A Google sign-in whose e-mail is verified and matches an existing account signs into that same account and no second `users` row is created.
- [AC-4] A Google sign-in whose e-mail is not verified is refused and does not link to any existing account.
- [AC-5] A request to a protected route without a session returns 401.

### Clubs

- [AC-6] A signed-in user creates a club with a member limit from 1 to 50 and becomes its host; a limit of 0 or above 50 is rejected with 400 and a sentence that names the range, on create and on edit.
- [AC-7] The host edits their club; another user trying the same receives 403 and the club is unchanged.
- [AC-8] The host deletes their club; another user trying the same receives 403 and the club still exists.
- [AC-9] The open-clubs list excludes clubs whose member count equals their capacity.
- [AC-36] A host who lowers a club's capacity below its current member count receives 409 and the capacity is unchanged.

### Memberships

- [AC-10] Joining a club with a free place creates exactly one membership row.
- [AC-11] Joining a full club returns 409 and no membership row is created.
- [AC-12] Joining a club the user already belongs to returns 409 and only one row remains.
- [AC-13] Two simultaneous joins for the last free place give one success and one 409.
- [AC-14] A user leaves a club they belong to and the membership row is deleted; leaving a club they do not belong to returns 404.
- [AC-15] A user cannot delete another user's membership; the attempt returns 403 and the row remains.

### Meetings

- [AC-16] The host schedules, edits and deletes meetings in their club; a non-host receives 403 and nothing changes.
- [AC-17] A member's meeting list shows only meetings in the future, from clubs they joined, soonest first.
- [AC-18] Scheduling a meeting with a start time in the past returns 400.

### Model feature

- [AC-19] With a fake client returning 3 valid questions and valid tags, the service returns a validated draft.
- [AC-20] Fewer or more than 3 questions, or an empty question, is rejected and the manual fallback is returned.
- [AC-21] A tag outside the fixed list, or more than 2 tags, is rejected and the manual fallback is returned.
- [AC-22] A client timeout, a 429 or a provider error returns the manual fallback and the request still succeeds.
- [AC-23] A missing API key returns the manual fallback without calling the client.
- [AC-24] A generated draft is not stored until the host saves the meeting.
- [AC-25] Only the host of a club can request a draft for that club's meeting; others get 403 and the model is never called. Empty or over-long notes are rejected with 400.
- [AC-42] Logs of a model call record only the outcome and duration, never the pasted notes or the model's answer; the API key travels in a header and never appears in a URL or body.

### MCP server

- [AC-26] Each MCP tool calls the same service function as its HTTP route, shown by a test that spies on the service.
- [AC-27] An MCP `join_club` call on a full club gives the same 409 outcome as the REST API and creates no row.
- [AC-28] Every MCP tool description is at least 20 characters long.
- [AC-43] The MCP server acts only as the owner of its token: a missing, invalid or expired token makes every club tool return a 401 tool error and change nothing, and a valid token never acts as another user.
- [AC-44] Only a hash of an access token is stored; the token itself is never in the database.
- [AC-45] Only a signed-in user can create an access token over HTTP.
- [AC-46] The MCP protocol loop answers initialize, ignores notifications, rejects unknown methods and tools with JSON-RPC errors, reports a failing tool as a result with isError, and never leaks the text of an unexpected error.
- [AC-47] The real MCP server process, started on a database file, answers as the token's user, refuses without a token, and survives a line that is not JSON.
- [AC-48] A host can list the clubs they run, and the meetings of a club are visible to its host and its members only; anyone else gets 403.
- [AC-49] `GET /api/config` tells the page whether Google sign-in is configured and lists the fixed tags, and reveals no secret.
- [AC-50] `/health` answers 200, `/` serves a titled page, and responses carry a Content-Security-Policy and `nosniff`.
- [AC-51] Every text colour pair in the design tokens has a contrast ratio of at least 4.5:1, and every border and focus ring at least 3:1, measured with `tools/contrast.js`.
- [AC-52] Stylesheets use design tokens only: no colour value outside `tokens.css` and no raw length in `app.css`.
- [AC-53] Signing out asks for confirmation first; Esc or "Stay signed in" keeps the session and only "Yes, sign out" ends it.
- [AC-54] The sign-in form refuses an e-mail with no @ sign with a sentence that says what to fix, and puts the focus back on the e-mail field.
- [AC-55] The calendar lists every meeting, past and future, of the clubs the signed-in user hosts or has joined, labelled "host" or "member", and nobody else's; over HTTP it needs a sign-in.
- [AC-56] Every club in the API carries its host's display name.
- [AC-57] `npm run seed` fills a local database with demo readers, clubs (one of them full), meetings in the past and the future, through the same services as the app, adds nothing when run twice, and refuses to run in production.
- [AC-58] The calendar screen shows a month grid on wide screens and the same meetings as a list on phones, lets the visitor move between months, states the role in text and not only in colour, and My shelf shows the next meeting.
- [AC-59] The open clubs list can be searched by club, book, author or host and says so in a sentence when nothing matches.

### UI

- [AC-29] The clubs list shows distinct loading, empty, error and success states.
- [AC-30] A failed join shows a readable sentence and not a JSON body.
- [AC-31] The model assist shows a working indicator while running and a visible failure message when it fails.
- [AC-32] No screen scrolls horizontally at 380, 768 or 1280 pixels wide.
- [AC-33] Signing in, joining a club and leaving it can be done with the keyboard alone, with a visible focus.

### Process

- [AC-34] One command runs all tests and reports at least 80% coverage including branches.
- [AC-35] A secret scan of the repository finds nothing.
- [AC-40] A Google callback whose state does not match the one stored in the session, or that arrives without a code, is refused with 400, creates no session, and the state cannot be reused.
- [AC-41] When Google is unreachable, returns an invalid ID token, or is not configured, the user gets a readable error (502 or 503) and password sign-in still works.
- [AC-38] A bad id, malformed JSON, an unknown address or an unexpected server error returns a JSON body with a readable sentence, and a 500 never contains a stack trace or internal detail.
- [AC-39] Signing out ends the session, and a protected route then returns 401.
- [AC-37] Migrations are applied once, in order, each inside a transaction; running them again changes nothing and a failed transaction rolls back completely, and work queued behind a transaction waits for it.
- [AC-60] A signed-in session is kept in the database: a new server process on the same database still knows it, an expired or unknown session is not honoured, and expired rows are swept out.
- [AC-62] The same services run on PostgreSQL: `?` placeholders become `$1, $2, ...`, a transaction uses one connection, commits or rolls back and always gives the connection back, and `DATABASE_URL` selects PostgreSQL while its absence selects a local SQLite file.
- [AC-63] Every text has a length limit (club name 100, description 1000, book title 200, author 100, meeting topic and place 200, a question 300, display name 60, e-mail 254, password 72 bytes); a longer one is refused with 400 and a sentence naming the limit, and text exactly at the limit is accepted. The forms stop typing at the same limits.
- [AC-64] An e-mail must look like name@domain.tld, and a display name that is not text is refused with 400 instead of crashing.
- [AC-65] Two registrations for the same e-mail at the same moment give one account and one 409; any other database failure is still reported as a failure.
- [AC-66] A meeting more than two years ahead is refused with 400, on create and on edit.
- [AC-67] An id larger than 2147483647 (a PostgreSQL integer) is refused as not valid over HTTP and in the MCP tools, instead of reaching the database.
- [AC-68] Five failed sign-ins for one account from one address block further attempts for it from that address for 15 minutes, with a 429 and a sentence that says how long; 20 failures from one address block that address for every account. Other accounts and other addresses are not affected, and a good sign-in clears the account's count.
- [AC-69] A password longer than 72 bytes (what bcrypt reads) is treated as wrong at sign-in without being hashed, and with the real hasher a 72-byte password works.
- [AC-70] Two first-time Google sign-ins for the same person at the same moment give one account, one identity and the same user; a duplicate-key error while linking is retried once and any other error is reported.
- [AC-71] Clubs I host shows a summary (clubs hosted, members in all, next meeting), and every club on the shelf lists carries its book cover and either its next meeting or a sentence saying none is scheduled; club lists show two columns when there is room and one on a phone.
- [AC-72] A person changes their display name: it is trimmed and saved; empty, longer than 60 characters or non-text is refused with 400 and nothing changes; a request that names anything but `displayName` or `avatar` (the e-mail, an id, a password hash) is refused with 400 and the e-mail never changes.
- [AC-73] A person picks an avatar from the fixed lists (16 icons, 6 colours) or clears it to go back to initials; an icon or colour not on the lists, or a half avatar, is refused with 400 and nothing is stored; a stored avatar that is no longer on the lists is not shown.
- [AC-75] Changing a password needs the right current password (wrong, missing or non-text gives 400, never 401, so the person stays signed in); the new password follows the sign-up rules; an account without a password sets a first one without a current one; five wrong current passwords from one address lock further attempts with 429.
- [AC-76] The profile routes need a signed-in session (401 otherwise), and a session whose user no longer exists is treated as signed out.
- [AC-77] Every club read carries its host's avatar, and club cards and the club page show it (or the host's initials).
- [AC-78] Migration 004 adds the two avatar columns, empty for every existing user, in both the SQLite and PostgreSQL sets.
- [AC-79] The picture colour inside an avatar has at least 3:1 contrast against each of the six avatar colours, measured by `tools/contrast.js`.
- [AC-80] The Profile screen: a menu tab; a heading that takes focus; name, avatar and password save separately and say what happened; the menu shows a new name or avatar at once; the picker has 16 icons and 6 colours, each drawn with a visible stroke, usable by keyboard with a visible focus ring; a Google-only account sees "Set a password" and no current-password field; a failed load shows the reason and Try again; no horizontal scroll at 380, 768 and 1280 px.
- [AC-81] A host can edit a meeting from the host page: the form opens filled with the saved date, place, topic, questions and tags, saving changes that meeting and adds no second one, and Cancel leaves it untouched.
- [AC-82] The row of seats on a club never contradicts the text beside it: one member always fills a seat, and a club with a free place never shows every seat taken.
- [AC-83] Google sign-in uses PKCE (S256): the sign-in address carries a challenge made from a random verifier that stays in the server-side session, the token request sends that verifier, the verifier is single-use, and a callback with no stored verifier is refused with 400.
- [AC-84] Changing a password (or setting a first one on a Google-only account) closes every other browser session of that account and keeps the one that made the change; a refused change closes nothing, and other people's sessions are never touched.
- [AC-85] Lowering a club's capacity can never leave it with fewer places than members, even when someone joins at the same moment: either the capacity change is refused with 409 or the join is, and the club never ends up over capacity.
- [AC-86] An id is valid by one rule, a whole number from 1 to 2147483647, written once and used by both the HTTP routes and the MCP tools.
- [AC-87] `GET /health` answers 200 with `{"status":"ok","db":"ok"}` when the database answers, and 503 with `{"status":"error","db":"down"}` when it does not; the log gets one plain sentence and never the connection string.
- [AC-88] The app stops at start-up, before it connects to anything, with exit code 1 and a sentence that names each missing setting and never a value: `SESSION_SECRET` set but blank in any mode, and `SESSION_SECRET` or `DATABASE_URL` missing when `NODE_ENV` is `production`. Unset outside production still works (a development secret and a local SQLite file).
- [AC-89] One host can make at most 10 model calls in 10 minutes (counted in memory, per user). The next request gets 429 with a sentence that says how many minutes to wait and offers the manual way, and the model is not called. Requests that are refused, or that never reach the model (no key, not the host), do not count.
- [AC-90] The club-name links on My shelf are at least as tall as the touch-size token (`--touch-min`, 2.75rem = 44 px), like every other link and button.

## Traceability

Every criterion above has at least one test whose title names its id (the browser criteria AC-29 to AC-33 and others are named in `tests/ui.test.js` and run by `tools/ui-check.js`). This table was built from the test files, and `node checks/ex3.mjs` checks the same thing. The criteria that refuse something name their status code in their own line (for example AC-2, 401; AC-7 and AC-8, 403; AC-11, 409; AC-36, 409).

| Criterion | Test file |
| --- | --- |
| AC-1 | `accounts.test.js`, `bcrypt.test.js` |
| AC-2 | `accounts.test.js`, `http.test.js` |
| AC-3 | `accounts.test.js`, `google.test.js` |
| AC-4 | `accounts.test.js`, `google.test.js` |
| AC-5 | `accounts.test.js`, `http.test.js` |
| AC-6 | `clubs.test.js`, `http.test.js` |
| AC-7 | `clubs.test.js`, `http.test.js` |
| AC-8 | `clubs.test.js`, `http.test.js` |
| AC-9 | `clubs.test.js` |
| AC-10 | `http.test.js`, `memberships.test.js` |
| AC-11 | `http.test.js`, `memberships.test.js` |
| AC-12 | `http.test.js`, `memberships.test.js` |
| AC-13 | `memberships.test.js` |
| AC-14 | `http.test.js`, `memberships.test.js` |
| AC-15 | `http.test.js`, `memberships.test.js` |
| AC-16 | `http.test.js`, `meetings.test.js` |
| AC-17 | `http.test.js`, `meetings.test.js` |
| AC-18 | `http.test.js`, `meetings.test.js` |
| AC-19 | `assistant.test.js`, `geminiClient.test.js`, `http.test.js` |
| AC-20 | `assistant.test.js` |
| AC-21 | `assistant.test.js` |
| AC-22 | `assistant.test.js`, `geminiClient.test.js`, `http.test.js` |
| AC-23 | `assistant.test.js`, `http.test.js` |
| AC-24 | `assistant.test.js`, `http.test.js` |
| AC-25 | `assistant.test.js`, `http.test.js` |
| AC-26 | `mcp.test.js` |
| AC-27 | `mcp.test.js` |
| AC-28 | `mcp.test.js` |
| AC-29 | `ui.test.js` |
| AC-30 | `ui.test.js` |
| AC-31 | `ui.test.js` |
| AC-32 | `ui.test.js` |
| AC-33 | `ui.test.js` |
| AC-34 | `ui.test.js` |
| AC-35 | `geminiClient.test.js` |
| AC-36 | `clubs.test.js` |
| AC-37 | `db.test.js` |
| AC-38 | `http.test.js` |
| AC-39 | `http.test.js` |
| AC-40 | `google.test.js` |
| AC-41 | `google.test.js` |
| AC-42 | `assistant.test.js`, `geminiClient.test.js` |
| AC-43 | `accounts.test.js`, `mcp.test.js` |
| AC-44 | `accounts.test.js` |
| AC-45 | `http.test.js` |
| AC-46 | `mcp.test.js` |
| AC-47 | `mcpProcess.test.js` |
| AC-48 | `clubs.test.js`, `http.test.js`, `meetings.test.js` |
| AC-49 | `http.test.js` |
| AC-50 | `http.test.js` |
| AC-51 | `contrast.test.js` |
| AC-52 | `contrast.test.js` |
| AC-53 | `ui.test.js` |
| AC-54 | `ui.test.js` |
| AC-55 | `http.test.js`, `meetings.test.js` |
| AC-56 | `clubs.test.js` |
| AC-57 | `meetings.test.js` |
| AC-58 | `ui.test.js` |
| AC-59 | `ui.test.js` |
| AC-60 | `sessionStore.test.js` |
| AC-62 | `postgres.test.js` |
| AC-63 | `validation.test.js` |
| AC-64 | `validation.test.js` |
| AC-65 | `validation.test.js` |
| AC-66 | `validation.test.js` |
| AC-67 | `validation.test.js` |
| AC-68 | `http.test.js`, `loginLimit.test.js` |
| AC-69 | `bcrypt.test.js`, `loginLimit.test.js` |
| AC-70 | `loginLimit.test.js` |
| AC-71 | `ui.test.js` |
| AC-72 | `http.test.js`, `profile.test.js` |
| AC-73 | `http.test.js`, `profile.test.js` |
| AC-75 | `http.test.js`, `profile.test.js` |
| AC-76 | `http.test.js`, `profile.test.js` |
| AC-77 | `clubs.test.js`, `http.test.js` |
| AC-78 | `profile.test.js` |
| AC-79 | `contrast.test.js` |
| AC-80 | `ui.test.js` |
| AC-81 | `ui.test.js` |
| AC-82 | `seats.test.js` |
| AC-83 | `google.test.js`, `googlePkce.test.js` |
| AC-84 | `profile.test.js` |
| AC-85 | `clubs.test.js` |
| AC-86 | `validation.test.js` |
| AC-87 | `health.test.js`, `http.test.js` |
| AC-88 | `startupCheck.test.js` |
| AC-89 | `assistant.test.js` |
| AC-90 | `contrast.test.js` |

## Spec vs result

- **Passed:** the MCP server (five club tools beside the two Exercise 1 tools, AC-26 to AC-28 and AC-43 to AC-47, and the Exercise 1 check 12/12); the service and data layers (accounts, clubs, memberships, meetings) have tests for AC-1 to AC-4, AC-6 to AC-18, AC-36 and AC-37, with 100% line, branch and function coverage on `src/services/` and 99.88% of lines, 97.31% of branches and 98.12% of functions on all of `src/` (190 tests, 178 passed, 12 browser tests skipped without Playwright).
- **Missed or reinterpreted:** AC-13 is tested on SQLite, where writers are serialised. On PostgreSQL the same guarantee comes from `SELECT ... FOR UPDATE` on the club inside the transaction; that SQL and the PostgreSQL driver (AC-62) are tested against a fake pool, and have not yet run against a real PostgreSQL server.
- **Changed after checking:** added AC-36 (capacity cannot drop below the member count) and AC-37 (migrations) after writing the services.
- **Changed after real use:** the first model name I chose (`gemini-2.5-flash`) answered 404 for a new API key, and the larger `gemini-flash-latest` was too slow for the 8 second limit (503 and timeout). `gemini-flash-lite-latest` returned valid questions and tags for real notes; the fallback message appeared correctly for each failure.
- **Passed (UI):** AC-29 to AC-33, AC-53, AC-54, AC-58 and AC-59 and the UI checklist, by `node tools/ui-check.js` (120 checks in headless Chromium against the real services and a fake model, plus the contrast and token tests AC-51 and AC-52 in `npm test`). These ran on a stand-in server, not on the Express app, and not in a real person's browser; the screens were later used by hand in a real browser on the public site.
- **Profile (release 1):** AC-72, AC-73, AC-75 to AC-78 and AC-79 have tests under `tests/`; AC-80 is checked by `node tools/ui-check.js` (the same 120 checks). The HTTP tests for the new routes were first written in a sandbox without `express`; they have since run in a full install with the rest of the suite (`npm test`, and the CI workflow). Colour themes are not built yet.
- **Remaining scope:** using the app on a real phone and with a screen reader, timing the first visit after the free host has slept, and a stress test of the last-place race (AC-13) against a real PostgreSQL server. Done since the first version of this section: a real Google sign-in on the public site (with PKCE, AC-83), the model feature against the real Gemini API, deployment on Render and Neon, the secret scan (AC-35), and a keyboard walk through the menu screens in a desktop browser.
