b65ad1a

# Review of yelnkn/webdev273223020 (CampusLab)

**Commit reviewed:** `b65ad1aa0c577ebe3139fda06d1966f1968b7dcc` (13 December 2026, "Docs: staff and MCP evidence, READINESS sections 6, 7 and 9")

This review is based on reading the code at this commit. I did not use a running copy of his app for it, and I did not change his repository. Links point to the exact lines at this commit, so anyone can open them.

## Findings

| ID | Title | Severity | Location | Source | Verdict | Evidence |
|---|---|---|---|---|---|---|
| R1 | Every signed-in user gets every user's e-mail address | Medium | [`routes/bookingRoutes.js` 44-55](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/routes/bookingRoutes.js#L44-L55), [`data/bookingRepository.js` 113](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/data/bookingRepository.js#L113) | A | Confirmed | `GET /bookings/all` only checks that there is a session. The query returns `users.email AS booked_by` for all bookings, and the dashboard shows that column. His `READINESS.md` already lists this (item 4), and `SPEC.md` AC-29 asks for it, so it is a known gap and not a hidden one. |
| R2 | The session cookie is not `secure` | Medium to High | [`app.js` 33-38](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/app.js#L33-L38) | A | Confirmed | The session is set up with `cookie: { secure: false }` and there is no `trust proxy` setting, so on his Render deployment the cookie may be sent over plain HTTP. His `READINESS.md` lists this (item 1, rated high there). |
| R3 | Whole pages and browser scripts are written inside route files | Low | [`routes/workstationRoutes.js` (1,761 lines)](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/routes/workstationRoutes.js), [`routes/authRoutes.js` (901 lines)](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/routes/authRoutes.js) | A | Unsure | The route files build full HTML pages with inline CSS and JavaScript. That mixes presentation with request handling and makes the files hard to read. It does not skip a layer: I found no SQL in the routes, and the staff check is made in [`services/staffService.js` 19-21](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/services/staffService.js#L19-L21). The role check at `workstationRoutes.js` line 26 only decides whether to show the staff panel. |
| R4 | Two zip files of old source are committed | Low | `campuslab-repo.zip` (56 files), `campuslab-changes.zip` (10 files) in the repository root | A | Confirmed | `git ls-files` lists both. They are stale copies of the code and tests. I searched them for keys and connection strings and found only test session secrets, so this is a hygiene problem and not a leak. |
| R5 | Focus, labels and contrast might be poor on the dashboard | None | [`routes/workstationRoutes.js` 1044-1170](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/routes/workstationRoutes.js#L1044-L1170), CSS around lines 144-155 and 714 | A | False positive | Every input has a `<label for>`, the page has `lang="en"`, status messages use `role="status"` with `aria-live`, a 3 px focus outline is defined and "outline: none" is not used, and the muted text colour `#556070` has a contrast ratio of 5.83 to 1 on the page background and 6.38 to 1 on white (calculated from the CSS variables), above the 4.5 to 1 minimum. I did not test it in a browser. |

## Precision per pass

| Pass | Tool and prompt | Confirmed | False positive | Unsure |
|---|---|---|---|---|
| A | Claude, read-only: "Read this project's routes, services, data layer, MCP server and model feature without running anything, and list possible authorization, layering, interface and accessibility problems with file and line." | 3 (R1, R2, R4) | 1 (R5) | 1 (R3) |

I opened the code for each confirmed finding (R1, R2 and R4) myself on GitHub before giving the verdict. R3 and R5 are my reading of the code and were not tested in a browser. The severity of each finding is my own choice.

## Confirmed issues no agent found

None found.

## The model feature and the MCP server

- **Model feature (Gemini suggestions):** `POST /suggestions` needs a signed-in user ([`routes/suggestionRoutes.js` 23](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/routes/suggestionRoutes.js#L23)), the text length is limited ([`services/suggestionService.js` 277](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/services/suggestionService.js#L277)), the key comes from the environment and the call has a timeout ([`lib/geminiClient.js`](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/lib/geminiClient.js)). I found no problem.
- **MCP server:** the booking tools take the user from the token and call the services ([`mcp-server/bookingTools.js` 132 and 141](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/mcp-server/bookingTools.js#L132)). There is no SQL in `mcp-server/`.

## Other checks

- SQL in the MCP server, routes and services: none found.
- Secrets: none in tracked files or in the git history (only placeholders in `.env.example`).
- Authorization: the booking, availability, suggestion and staff routes answer 401 without a session. Cancelling a booking checks that it is the user's own ([`services/bookingService.js` 123](https://github.com/yelnkn/webdev273223020/blob/b65ad1aa0c577ebe3139fda06d1966f1968b7dcc/services/bookingService.js#L123)).
- Not done: `npm audit` and starting the app from its Dockerfile.

## Replies to the review of my project

I have not received his review of my project yet. I will answer each finding here, as fixed (with the commit hash) or disputed (with evidence), when I do.
