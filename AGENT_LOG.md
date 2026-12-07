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

**What I changed by hand:** I made changes of my own as I had limits set regarding the member limit on a club, for example there is an upper menber limit and when  changes are made, the new limit cannot fall below current members.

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