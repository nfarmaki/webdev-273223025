# Book Club Manager

A place for reading circles. Readers browse open clubs and join one while there is a free seat; hosts create a club, set its member limit and current book, and schedule meetings. When a host writes up a meeting, an optional assistant drafts three discussion questions from their notes, which the host edits before anything is saved.

**Live:** https://book-club-manager-mlt7.onrender.com (a free host: the first visit after a quiet spell can take up to a minute)

## What it does

- Sign up with e-mail and password, or continue with Google. Hosts and readers use the same account; you are a host of the clubs you create.
- Open clubs with seats, search by club, book, author or host, and a club page with its book and meetings.
- A calendar of the meetings of every club you host or have joined, as a month grid on a wide screen and a list on a phone.
- A host's screens: create and edit a club, add meetings, ask the assistant for discussion questions.
- A profile page: change your display name, pick an avatar (16 reading icons in 6 colours, or your initials), and change or set a password. Your e-mail can't be changed.
- An MCP server, so an AI assistant can list clubs, join and leave them, and read upcoming meetings, acting as one signed-in user.

## Run it on your computer

```bash
npm install
npm start          # http://localhost:3000, with a local SQLite file
npm run seed       # optional: demo readers, clubs and meetings
```

Copy `.env.example` to `.env` for local settings. Real keys never go into git. Without `GEMINI_API_KEY` the assistant shows its manual fallback; without Google credentials the Google button is hidden.

## Tests

```bash
npm test                 # all tests
npm run coverage         # tests with coverage gates, branches included
node tools/ui-check.js   # the browser check (needs Playwright; see the top of the file)
```

## Documents

- `SPEC.md`: the specification and every acceptance criterion (`AC-n`); each one is named in a test title.
- `READINESS.md`: how the deployment is checked, what fails and how, and the known gaps.
- `docs/DEPLOY.md`: Neon (PostgreSQL) and Render setup. `docs/UI.md`: the UI checklist with screenshots.
- `AGENTS.md`: the working rules for AI agents in this repository.

## Built with

Node.js 22, Express 5, plain HTML, CSS and JavaScript modules, SQLite locally and PostgreSQL (Neon) in production, Google's Gemini API for the assistant.

## How this was built

I wrote the specification and worked through the code, and I check its work with tests. The sessions are recorded in `AGENT_LOG.md` and the usage in `USAGE.md`.
