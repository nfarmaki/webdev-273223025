# Readiness: Book Club Manager

Written 2026-11-30. Each claim says how it was checked, and what has not been checked is listed under known gaps.

## Live URL

`https://book-club-manager-mlt7.onrender.com` (also in `course.json`). Render runs the app from the `Dockerfile` on its free plan; Neon holds the PostgreSQL database.

- Check it: open `/health`; it answers `{"status":"ok","db":"ok"}` (and 503 `{"status":"error","db":"down"}` when the database does not answer, AC-87). Then open `/`, register an account and join a club.
- `node checks/ex4.mjs` makes the same request and reads the page title.
- A free Render service sleeps after about 15 minutes without a visit and needs up to a minute to wake, so open the address a few minutes before presenting.
- How I checked: opened `/health` in my own browser and got `{"status":"ok"}`; registered and signed in on the public site and signed in with Google (test user).

## Environment variables

Real values live only in Render's dashboard. The repository holds `.env.example` with placeholders.

| Variable | What it is for | Set on Render |
| --- | --- | --- |
| `NODE_ENV` | `production` turns on secure cookies and refuses the demo seed | yes |
| `DATABASE_URL` | Neon connection string; without it the app uses a local SQLite file | yes |
| `SESSION_SECRET` | signs the session cookie; the app refuses to start in production without it | yes |
| `PUBLIC_BASE_URL` | the site's own address, used to build the Google redirect address | yes |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in; the button is hidden when either is missing | yes |
| `GEMINI_API_KEY` | the model feature; without it the manual fallback shows | yes |
| `MODEL_NAME` | optional; overrides the default `gemini-flash-lite-latest` | no |
| `MCP_TOKEN` | session token the MCP server acts as; used on my computer, not by the website | no |
| `PORT` | set by Render | automatic |

- How I checked: `node checks/ex2.mjs` confirms `.env.example` lists the app's variables and that no secret is committed; I also searched the files and the whole git history for key and password patterns and found none.

## What happens when things fail

| Failure | What the person sees | Why |
| --- | --- | --- |
| Model slow, down, rate-limited or invalid output | "Suggestions are unavailable. Write the questions yourself." and the typed notes stay | 8 second timeout, fallback in `discussionAssistant`; AC-19 to AC-25 |
| Rule broken (full club, not the host, bad input) | a sentence from the server, never JSON | `AppError` messages shown by the screens; AC-30 |
| Network drops | an error state with a Try again button that recovers | AC-29 |
| Unexpected server error | "Something went wrong on our side. Please try again."; details only in the log | `errorHandler` |
| Render service asleep | the first request takes up to a minute | free tier |
| Server restarts or redeploys | people stay signed in | sessions are stored in the database (AC-60) |

- How I checked: failures forced in the browser check (`node tools/ui-check.js`: dropped connection, 500, refused join, model failure) and in the unit tests; the real Gemini API produced the fallback for a 404, a 503 and a timeout during development.

## The four states of one screen

The open clubs list: loading (a placeholder while the list is held back), empty (says what the list is for and what to do), error (a sentence and Try again), success (shelf of clubs with seats and search). Screenshots: `docs/screenshots/03-clubs-loading.png`, `05-clubs-empty-380.png`, `06-clubs-error-380.png`, `04-clubs-success-380.png`; all of them are embedded in `docs/UI.md`.

- How I checked: `node tools/ui-check.js` forces each state in headless Chromium (AC-29), run through `tests/ui.test.js`.

## Request waterfall

The page is plain HTML, one stylesheet pair and twelve small JavaScript modules, with no framework and no images, so a first visit is: the HTML, `tokens.css`, `app.css`, twelve module files, then `/api/config` and `/api/me`, then the data for the screen. All of it comes from one origin (the Content Security Policy allows nothing else), so there is one connection and no third-party request.

- Measured once on 7 Dec 2026 (Chrome Incognito, cache disabled): the signed-out sign-in page made 17 requests and finished in 342 ms. See known gap 4 for the numbers and for what is still not timed.

## Security

- Passwords are stored as bcrypt hashes (AC-1); login errors do not say which half was wrong.
- The session cookie is `httpOnly`, `sameSite=lax` and `secure` in production; Express trusts Render's proxy so the secure flag works. Sessions expire after seven days and are kept in the database.
- Content Security Policy allows only the site's own scripts and styles; also `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, and no `X-Powered-By`.
- Sign-in attempts are rate limited (AC-68), passwords are capped at bcrypt's 72 bytes (AC-69), and every text has a length limit (AC-63).
- Authorization is in the service layer, so the web API and the MCP tools cannot disagree (AC-5, AC-7, AC-8 and AC-47). A request body is limited to 100 KB.
- Profile changes (name, avatar, password) go through one service that only ever acts on the signed-in person (AC-72 to AC-76); a password change needs the current password and wrong guesses are rate limited like sign-ins; the e-mail cannot be changed, so nobody can claim another person's Google link.
- A Google sign-in links to an existing account only when Google says the e-mail is verified (AC-3, AC-4).
- All SQL uses placeholders; the interface turns `?` into `$1, $2` for PostgreSQL.
- How I checked: the tests named above, `node checks/ex2.mjs`, a search of the tree and history for secret patterns, and reading `src/app.js`.

## Known gaps, ranked by risk

1. **The PostgreSQL SQL and driver have not run against a real PostgreSQL server in tests.** They are tested against a fake pool (AC-62), but the public site does run on Neon and registering, joining and the Google sign-in worked there by hand. A last-place race on Postgres (AC-13) is protected by a row lock that I have not stress-tested.
2. **Sign-in guessing is slowed, not stopped.** Five failures per account and address, and 20 per address, block for 15 minutes (AC-68). The counts are in the server's memory, so a restart clears them and several servers would not share them; creating accounts (registration) is not limited.
3. **`/health` did not check the database**, so it said "ok" when only the web server was up. Fixed in the code on 13 Dec 2026 (AC-87): it now runs a quick query and answers 503 when the database does not answer. The tests cover the 503; I have not yet seen it on the live site, because that needs the database to be unreachable.
4. **Page speed is measured once, warm, and the first visit after idle is not.** On 7 Dec 2026 I loaded the signed-out sign-in page on the public site in a Chrome Incognito window (extensions off, cache disabled, home connection): 17 requests, 35.6 kB transferred, DOMContentLoaded about 250 ms, everything finished at 342 ms. Signed in, the Open clubs page with the demo data took 19 requests, 38.1 kB transferred, DOMContentLoaded about 280 ms and finished at 513 ms. Each was one run with the free Render service already awake. One cold start was seen on 7 Dec 2026 at about 04:21, after about 55 minutes without visits (a new server instance started in Render's log at 04:21:20): the first page took about 10 seconds to appear, judged by eye and not measured with the Network tab. Render's own notice warns that it can take 50 seconds or more, so I treat 10 seconds as one observation, not a promise. The keyboard flow was also checked by hand on a desktop browser; it has not been tried on a phone or with a screen reader.
5. **The demo data on the public site was entered by hand,** with a password that is not in the repository, using made-up names and addresses. The seed (`npm run seed`) is local only and refuses production, so the published seed password never works on the public site. Delete the demo accounts after the defence if they are no longer needed.
6. **Free-tier limits:** Render sleeps when idle; Neon's free plan and the Gemini free tier have usage limits and their data-handling terms apply to what is sent.
7. **Logging is plain text to Render's log;** there is no alerting.
8. **Fixed on 14 December 2026 (peer review R1):** changing a password now ends the other browser sessions (AC-84) and also deletes every MCP token of that account, so an access token made earlier stops working. The test is in `tests/profile.test.js`; the fix commit is `52fa203`. The profile routes and tests are described in `docs/PROFILE_EXPLAINED.md`; the HTTP tests need one run on a full install.

## Model feature in production

- What leaves the app: only the notes text the host pasted and the fixed list of tags, sent to Google's Gemini API from the server. Names, e-mails, ids, club data, passwords and session tokens are never sent, and the logs record only the outcome and duration of a call, never the text.
- Model: `gemini-flash-lite-latest`, a Google alias that may point to a different model over time; the 8 second timeout and the validation keep the feature safe when it does.
- What happens when the provider is down: timeout, 429, 5xx, an empty answer or output that fails validation all give the manual fallback; the meeting can still be saved by hand. Logged outcomes: `no-key`, `http-404`, `http-503`, `http-429`, `timeout`, `empty`, `invalid-or-error`.
- Cost of one call: about 300 tokens in (a pasted blurb, the tag list and instructions) and at most about 300 tokens out (three questions of up to 200 characters, up to two tags, JSON). Google's Gemini API page for Gemini 3.5 Flash-Lite (`gemini-3.5-flash-lite`, stable) gives a paid-tier list price of $0.30 per million input tokens and $2.50 per million output tokens (read on 7 Dec 2026). That is about $0.00009 plus $0.00075, so roughly $0.0008 or under 0.1 cent per call. The project uses the free tier, so it costs nothing so far. Thinking tokens, if the model uses them, count as output and would raise the figure.
- Still to confirm before the defence: that the alias `gemini-flash-lite-latest` really points to `gemini-3.5-flash-lite`. Google's pages I read do not say what the alias points to, only that "latest" aliases are switched when a new model is released, so the price above is for the model I expect it to be, not one I have proved it is. The free tier's data-use terms are written up in `DEFENSE.md`.
- How I checked: the live feature worked against the real API with real notes (Hamlet), and the fallback appeared for each real failure; the unit tests use a fake client (AC-19 to AC-25, AC-42).

## MCP server in production

- The MCP server (`npm run mcp`) is not part of the public website. It runs on my computer, speaks the protocol over standard input and output, and connects to the same database as the app through the same service functions.
- Who may call its tools: only the holder of `MCP_TOKEN`, a session token created from the web API for one user; only its hash is stored (AC-44) and it expires after 30 days. Every tool call acts as that user and can do exactly what that user may do (join and leave clubs, list their clubs and meetings); a missing, wrong or expired token is refused with a 401 message, and nobody else's data is reachable (AC-26 to AC-28, AC-43 to AC-47).
- To point it at the public data, set `DATABASE_URL` to the Neon string in the environment of the process that starts the server.
- How I checked: `tests/mcpProcess.test.js` starts the real server process and calls it as the token's owner and as nobody; `node checks/ex3.mjs` finds at least three project tools that call the service layer.
