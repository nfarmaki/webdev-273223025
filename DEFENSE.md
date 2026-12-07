# Defence notes

## What it does

Book Club Manager is a website where a host creates a book club with a member limit and a current book and schedules its meetings, and other users browse open clubs, join one if a place is free, and see its meetings.
An assistant can do the same things through the MCP server.

## The three files I will open

1. `src/services/memberships.js`, because this is where the rule for joining a club is
   enforced. It checks that you are not already a member and that the club is not full,
   and it does this inside one transaction so two people cannot take the last place.
2. `src/routes/clubs.js`, because it shows the boundary between layers. The route only
   reads the request and calls the service. No rules are in it, so all the rules live in
   the services, and both the web routes and the MCP tools call them.
3. `src/services/discussionAssistant.js`, because it is where the model is called.
   It has an 8 second timeout, it checks the answer, and it falls back to writing the
   questions by hand if anything goes wrong.

## Decisions I can defend

- Stack: I chose Node 22 with Express 5, plain HTML, CSS and JavaScript modules, SQLite on my computer and PostgreSQL (Neon) on the live site. I chose plain JavaScript with no front-end framework because there is no build step, so every line the browser runs is a file I can open and explain. I rejected a framework like React because it adds a lot of machinery for a project this size. I chose SQLite for fast local tests and PostgreSQL for production because the live host does not keep files on disk. I would change my mind about the framework if the screens became much bigger or shared a lot of state.

- Where the rules live: In the services folder, `src/services`. Routes only read the request and send the answer, and the repos file holds all the SQL. I put the rules in services because the website and the MCP server both need them, so they exist once. I rejected putting checks in the routes, because the MCP server would need its own copy and the two could disagree. I would change my mind only if the app had a single way in.

- Authentication and authorization: A person signs in with an e-mail and password, or with Google. Passwords are stored only as a bcrypt hash. Google sign-in links to an existing account only when Google says the e-mail is verified, so one person has one account. Sign-in is a cookie that lasts 7 days, and the session is stored in the database. Authorization (for example "only the host can change this club") is checked in the services, not in the routes or the screen. I rejected linking Google by any e-mail, because someone could create a Google identity with another person's address and take over that account. When someone changes their password, every other browser they were signed in on is signed out, and the one they changed it in stays signed in. A test covers this.

- The model, and why that one: I used Gemini (`gemini-flash-lite-latest`) because it has a free tier, I already had an account, and it can return structured JSON that is easy to check. It only has to write three short questions, so a small fast model is enough. The service waits at most 8 seconds, checks that the answer is exactly three questions and at most two tags from a fixed list, and otherwise falls back to the host writing the questions. I send only the notes the host pasted, never names, e-mails or club data. I rejected calling the model from the route, because it would be harder to test and to limit. I would change my mind if the free tier's terms were not acceptable for the text being sent. I read Google's free-tier terms: Google may use the pasted text to improve its products and human reviewers may read it, so the form tells hosts not to paste personal or private information. The terms also say users in the EEA should be served through a paid account, so before a real launch I would switch to one. For this project the feature has a small group of users, and I note that as a known limit.

- What the MCP server exposes, and what it deliberately does not: It has five tools: list open clubs, show my clubs, join a club, leave a club, and show upcoming meetings. Each calls the same service function as the matching button, and acts as the one user the token belongs to. It does not create clubs, change passwords or read other people's data, so a wrong call by an assistant can do only what a normal member could. I would add more tools only if each one used an existing service function and had a clear description.

- The database shape: There are six tables: users, auth_identities, books, clubs, meetings and club_memberships. The many-to-many is between users and clubs, stored in club_memberships, because a person joins many clubs and a club has many members, so neither table can hold the link. Its primary key on the pair of user and club makes a second join of the same pair impossible. Migrations 001 to 004 build and change the tables, in order, for both SQLite and PostgreSQL.

- When Google sends the user back to my site, it adds a one-time code to the address. If someone stole it, they could trade it for a login. To stop that, before sending the user to Google my server makes a code verifier and keeps it in its own server-side session. Google only receives a fingerprint of it (the code challenge). When my server trades the code for a login, it sends the real code verifier, and Google checks that it matches the fingerprint. A thief who steals the code does not have the code verifier, so Google rejects the request.

## How I know it works

- Every promise in SPEC.md has a number (AC-1 to AC-82, 80 of them). Each number appears in the name of at least one test, and a course check script (`checks/ex3.mjs`) fails if one is missing. So I can pick any promise and show the test that proves it.
- Tests: the last `npm test` run had 181 tests, 169 passed, 0 failed and 12 skipped. The 12 skipped are the browser tests, because Playwright is not installed in the Codespace. The tests cover the services (joining, leaving, meetings, profile, sign-in), the HTTP routes, the database migrations, the model service with a fake model that never calls the real one, the MCP tools, and the colour contrast. Coverage is 99.87% of lines and 97.23% of branches for the whole project, and 100% for the service layer. Coverage tells me which lines the tests ran, but not whether the behaviour is right or whether the page looks right.
- Browser checks: 120 checks drive a real Chromium browser through the app at 380, 768 and 1280 pixels wide. They check that nothing scrolls sideways, that every keyboard stop shows a focus ring, that loading, empty, error and success states appear, and that things like joining, editing a meeting and the profile page work. On a first visit with the cache turned off, the page was usable in about a third of a second and fully loaded in about 0.6 seconds, with roughly 40 kB of my own files.
- Course checks: `node checks/ex4.mjs` passed 34 of 34, including that the live site's `/health` answers 200 and the page has a real title.
- What I checked by hand: I opened the live site, registered, joined a club, signed in with Google and used the profile page. I also went through sign-in, joining and leaving a club, signing out and the host meeting form on the live site using only the keyboard, and everything worked.

## What is wrong with it

1. The PostgreSQL code has only been tested against a fake database in the automated tests. It works by hand on the live site, but the "last place" lock has not been stress-tested. I would fix this by running the tests against a real PostgreSQL in CI.
2. Wrong password guesses are slowed but not stopped. The counters live in the server's memory, so a restart clears them, and registering new accounts is not limited at all. I would keep the counters in the database and limit registration too.
3. `/health` says "ok" even when the database is down, because it only checks the web server. I would make it run a quick query.
4. I measured the live site on 7 December 2026 in an Incognito window with the extensions off. The sign-in page made 17 requests, transferred 35.6 kB and finished in 342 ms. The signed-in Open clubs page made 19 requests and finished in 513 ms. Each was one run, with the site already awake. I checked the keyboard by using only Tab, Shift+Tab, Enter and Space, with no mouse, to reach every screen in the menu: Open clubs, My shelf, Calendar, Host and Profile. Everything could be reached and used. I saw one cold start on 7 December 2026: after about 55 minutes without visits, the first page took about 10 seconds to appear (results may vary), and Render's own notice warns it can take 50 seconds or more.
5. A password change does not remove MCP tokens, so a token made earlier keeps working until it is replaced. I would delete the user's tokens when the password changes, the same way I now delete their other sessions.
6. The live site has demo accounts, clubs and meetings that I entered by hand through the normal sign-up and club pages, with a password that is not in the repository. The seed script, whose demo password is published in the repository, refuses to run in production, so that password does not work on the live site. The data uses made-up names and addresses, and I can delete it with one query. I made a Neon backup branch with no expiry before the defence, so I can restore the data if something is deleted.

## The thing in this repository I did not write and cannot explain

The Google sign-in code in `src/infra/googleClient.js`. I understand the steps (the state value, the code exchange, reading the ID token and checking who issued it, who it is for and whether it has expired). I do not yet fully understand why the token's signature is not checked, and what exactly protects against a forged token. Before the defence I will read the OpenID Connect part about tokens from the token endpoint and be able to explain it.