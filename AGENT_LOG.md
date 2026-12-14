# Agent Log

## Session 1 — Project setup

**Date:** 2026-11-29

**Goal:** Choose the project topic and establish `SPEC.md`, `AGENTS.md`, and the first working vertical slice for Book Club Manager.

**Tool:** Gemini CLI.

**Actions:** I reviewed the course brief and chose Book Club Manager as a custom topic sized to meet all project requirements. I defined the core domain, constraints, and agent rules, then used Gemini CLI to draft `SPEC.md`, `AGENTS.md`, the initial database migration, the first services, and unit tests. I reviewed the generated spec and service layer against the brief before running the suite.

**Checkpoints used:** Ran the test suite and checked the spec structure against the course checklist.

**Changes made:** Added `SPEC.md`, `AGENTS.md`, the initial database migration, core services, and tests.

**Result:** 32 tests pass; the spec check passes once these logs exist.

**Checkpoints used:** I checked the agent's work myself between steps before accepting it.

**What I changed by hand:** I made changes of my own as I had limits set regarding the member limit on a club, for example there is an upper member limit and when changes are made, the new limit cannot fall below current members.

## Session 2 — Interface, sign-in and the model feature

**Date:** 2026-11-29

**Goal:** Build the UI screens, complete two-way sign-in, and connect the real Gemini API with a working fallback.

**Tool:** Gemini CLI.

**Actions:** I directed Gemini CLI to build the screens using a shared set of CSS design tokens, a sign-in page with Google OAuth, a sign-out confirmation flow, a calendar, search, and a demo seed. I provisioned the Gemini API key myself, tested the live integration, and hit real failures on two model names (a 404, then a 503 and a timeout). Based on those failures, I switched the default model to `gemini-flash-lite-latest` and confirmed the timeout and fallback behaviour worked end-to-end.

**Checkpoints used:** Audited every screen at 380px, 768px, and 1280px in headless Chromium (`tools/ui-check.js`) and checked text contrast with `tools/contrast.js`. Verified the model feature returned valid questions for real notes and surfaced the fallback UI on each real failure.

**Changes made:** `public/` (screens and CSS design tokens), `tools/ui-check.js`, `tools/contrast.js`, `src/seed.js`, AC-48 to AC-59 in `SPEC.md`, and `docs/UI.md` with screenshots.

**Result:** The headless Chromium check and contrast checks pass; live model calls and failure fallbacks are verified. Remaining to verify manually: keyboard-only navigation on a real browser and on a phone.

## Session 3 — Deployment on PostgreSQL

**Date:** 2026-11-29 to 2026-11-30

**Goal:** Deploy the application to a persistent public URL backed by PostgreSQL so data and sessions survive restarts.

**Tool:** Gemini CLI.

**Actions:** To keep local development simple while persisting data in production, I had Gemini CLI refactor all database calls to be asynchronous behind one interface with separate SQLite and PostgreSQL drivers and separate numbered migrations, move browser sessions into the database, and generate the `Dockerfile`, `render.yaml`, and `docs/DEPLOY.md`. I handled all cloud and auth configuration manually: provisioned the Neon database and Render service, added environment secrets in the Render dashboard (keeping all secrets out of the repository), configured the Google OAuth client in Testing mode, and updated `liveUrl`.

**Checkpoints used:** Tested `/health`, registration, password sign-in, and Google sign-in directly on the live Render URL. Audited `READINESS.md` and the test suite against `SPEC.md` acceptance criteria.

**What I caught and corrected:**
- Fixed a flaky test that raced the sign-out dialog closing (the test assertion was wrong, not the app).
- Noticed the UI acceptance criteria had no runnable test under `tests/`, so I added tests that invoke the browser check.
- Corrected several acceptance-criterion IDs that had been misnumbered in `READINESS.md`.

**Changes made:** `src/data/` (SQLite/PostgreSQL drivers and `connect.js`), `src/infra/sessionStore.js`, asynchronous services and routes, `Dockerfile`, `render.yaml`, `docs/DEPLOY.md`, `READINESS.md`, AC-60, and AC-62.

**Result:** The public site responds on `/health`, and local sign-up, local sign-in, and Google sign-in work in production. Known gap documented in `READINESS.md`: the PostgreSQL driver is currently tested against a fake pool only.

## Session 4 — Profile page

**Date:** 2026-11-30

**Goal:** Let signed-in users update their own display name, avatar, and password (colour themes were designed and deferred to a later release).

**Tool:** Gemini CLI.

**Actions:** Before generating any code, I scoped the feature and security boundaries with the agent—deciding not to allow e-mail changes (to avoid breaking verified account linking) or photo uploads, and documenting why. I reviewed avatar and theme options via a clickable mockup and approved a written design and implementation plan (`docs/superpowers/`). I then had Gemini CLI build the feature test-first in order: migration 004 and avatar lists, the profile service, the two HTTP routes, an avatar contrast check, and the profile screen.

**Checkpoints used:** Ran the new service tests, ran the 114-check browser suite, and visually inspected the generated screenshots.

**What I caught and corrected:**
- By inspecting the screenshots, I caught that the initial avatar colour circles rendered empty because a later CSS rule overrode them, and had the cascade fixed.
- Caught and corrected a browser check that asserted against an older success message even though the app behaved correctly.

**Changes made:** `migrations/*/004_profile.sql`, `src/services/profile.js`, `publicUser.js`, `validate.js` (single shared password rule for sign-up and password change), `src/routes/auth.js`, `public/js/profile.js`, `public/js/avatars.js`, menu and club cards, and AC-72 to AC-80 in `SPEC.md`.

**Result:** The new service tests and all 114 browser checks pass. The HTTP tests for the new routes could not run in the writing environment (no `express` installed there) and are queued for a full-install run.

## Session 5 — Bug fixes, defence preparation and clean-up

**Date:** 2026-11-30 to 2026-12-01

**Goal:** Fix two interface bugs, prepare defence notes, and tidy the repository.

**Tool:** Gemini CLI.

**Actions:** I asked Gemini CLI to fix the two interface bugs and assist with repository clean-up and defence preparation, reviewing every change before accepting it.

**Checkpoints used:** Ran the test suite, manually tested the live site for keyboard-only navigation and cold-start/load time, and read the output of every git command before moving on.

**What went wrong and how I resolved it:**
- A `git push` was rejected because I had not pulled the latest remote commit; pulled and re-pushed cleanly.
- Investigated a browser console error during live testing and confirmed it came from a browser extension rather than the app.

**What I wrote by hand:** Wrote my own explanations in `DEFENSE.md`, updated the approval line in `SPEC.md`, and added a warning sentence directly to the host form.

## Session 6 — Gap fixes, audit against the exercises and document corrections

**Date:** 2026-12-07 to 2026-12-13

**Goal:** Close the gaps listed in READINESS.md, check the repository against the four exercise pages, and make the documents say what the code and the tests really show.

**Tool:** Gemini CLI.

**Autonomy level:** The agent edited files, ran the tests and the course checks, and committed under my name. It pushed only after I wrote "push".

**Actions:** On 7 December the agent closed gaps one at a time, test first: other sessions are signed out when the password changes, PKCE (S256) in the Google sign-in, changing a club's capacity in one locked transaction, one shared rule for what a valid id is, and a page icon. We also recorded the measured page speed and a cold start in READINESS.md. On 13 December I asked it to check the repository against the four exercise pages. It reported the gaps, and I told it to fix them. It added AC-87 (`/health` asks the database and answers 503 when it is down) and AC-88 (the app stops at start-up and names a missing setting), each as a `test(...)` commit followed by a `fix(...)` commit. It also added a Traceability table and a table of how each screen is drawn to SPEC.md, and corrected the MCP README.

**Checkpoints used:** `npm test` in my Codespace (190 tests, 178 passed, 12 browser tests skipped because Playwright is not installed there), `npm run coverage` (both gates passed), `node checks/ex2.mjs`, the MCP check (12 of 12), CI on GitHub (green on the pushed commits), and the live `/health` after the deploy.

**What went wrong and how I resolved it:**
- On 7 December the agent told me no cold start had happened. Render's logs showed a new instance had started, so I had it record the cold start in READINESS.md instead.
- The first Traceability table showed 12 UI criteria with no test. The cause was that the UI tests build their titles from pairs of id and text, and the generator did not read those. The generator was fixed and the table made again: all 86 criteria now point to a test.
- A draft of the screens table said the Profile screen shows at once. The code loads the user first, so it shows "Loading…" and then the form. The text was corrected.
- The agent's own workspace had no `express` or `bcryptjs`, so the HTTP tests could not run there. I ran them in my Codespace.
- The GitHub Contributors box kept showing an extra name that is not mine even though GitHub's API lists only me. I could not fix this, because the box is GitHub's own cached view.

**Changed in review:** I corrected DEFENSE.md and README.md myself (commits 37e61a1 and c2007b6), and I took every test and coverage figure in the documents from my own Codespace run, not from the agent. I also took the fixed `/health` gap out of the list of known gaps.

**What the agent did that I did not ask for:** It chose to make two new acceptance criteria (AC-87, AC-88) and a start-up check for the gaps the audit found, and it added the Traceability table and the screens table to SPEC.md. I accepted all of it.

**Changes made:** `src/services/health.js`, `src/infra/startupCheck.js`, `src/data/repos.js`, `src/services/index.js`, `src/app.js`, `src/server.js`, `.env.example`, `tests/health.test.js`, `tests/startupCheck.test.js`, `tests/http.test.js`, `SPEC.md`, `READINESS.md`, `docs/DEPLOY.md`, `mcp-server/README.md`.

**Result:** 190 tests, 178 passed, 12 skipped; 99.88% of lines and 97.31% of branches for all of `src/`, and 100% for `src/services/`. The live `/health` answers `{"status":"ok","db":"ok"}`. I have not seen the 503 on the live site.
