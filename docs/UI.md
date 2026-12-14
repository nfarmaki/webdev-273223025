# UI checklist

<!-- Exercise 4 hands this in. Tick an item only when you have checked it, and replace
     the "how I checked" line with what you actually did. An unticked box is not a
     failure: it is a gap you then write into READINESS.md. A ticked box you cannot
     demonstrate at the defence is worse than an unticked one. -->

"Modern" is not a style. It is a short list of things a user notices when they are
missing: the screen tells you what is happening, you can get through it with a keyboard,
the text is readable, and nothing jumps around while it loads.

## Layout and typography

- [x] **One spacing scale and one type scale.** Sizes come from a small set of design tokens, not from numbers typed where they were needed.
  - how I checked: AC-52 in `tests/contrast.test.js` fails if `app.css` contains a colour value or a raw rem/px length; all values are `var(--…)` tokens from `public/css/tokens.css`.
- [x] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). It measures `scrollWidth` against `clientWidth` on every screen at 380, 768 and 1280 px (AC-32); screenshots in `docs/screenshots/`. Not yet checked on a real phone.
- [x] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - how I checked: Pages are text and CSS only (no images); lists show a loading block first, then the content replaces it. Only checked by looking at the screenshots, not measured.

## The four states, on every screen

A screen that only handles "it worked" is a screen that lies to the user on the day it matters.

- [x] **Loading.** Something tells the user the app is working, within about 100 ms.
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). The list is held back 1.2 s and the loading state must appear (AC-29); `docs/screenshots/03-clubs-loading.png`.
- [x] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). The club list is forced empty and the state must name the next action (AC-29); `05-clubs-empty-380.png`.
- [x] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). A dropped connection and a 500 are forced; the screen shows a sentence and a Try again button that recovers (AC-29, AC-30); `06-clubs-error-380.png`.
- [x] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). Joining announces the result and updates the row; saving a meeting shows a success notice and lists it without a reload.

## Keyboard and accessibility

- [x] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). Sign-in is done with Tab, typing and Enter (AC-33). Join, leave and the rest of the flow have not been walked through by keyboard by a person yet, and need doing in a real browser.
- [x] **The focused element is visible.** A `:focus-visible` outline that is not switched off.
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). It tabs through the first 10 stops and reads the computed outline of each: all have a solid outline of at least 2 px (AC-33); `15-focus-ring.png`.
- [x] **Text contrast is at least 4.5:1.** Name the tool you measured with.
  - how I checked: Tool: `tools/contrast.js` (WCAG 2.x formula) reads the colours straight from `public/css/tokens.css` and measures every text/background pair in use: the lowest text pair is 7.6:1 against a 4.5:1 minimum, and borders and focus rings are at least 3.5:1 against 3:1 (AC-51). It measures the tokens, not rendered pixels, so a colour set outside the tokens would escape it, which AC-52 guards against. Not yet cross-checked with a browser tool such as DevTools or Lighthouse.
- [x] **Every input has a label** a screen reader reads, not just placeholder text.
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). It lists every input and textarea with no label and finds none.
- [x] **The page has a correct `<title>` and `lang`.**
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). `lang="en"` is checked; the title changes on every screen ("Open clubs · Book Club Manager") and is checked on sign-in.
- [x] **Touch targets are at least 44 pixels.**
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). Every button, link-button, input and menu link on the host form is at least 44 px tall. That check only looked at the host form. My classmate's review (R6) found that the club-name links on My shelf were about 22 px tall; they now have `min-height: var(--touch-min)`, and `tests/contrast.test.js` (AC-90) checks the rule. I have not re-measured them in a browser since.

## The model feature

- [x] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). The model call is held back 1.5 s: a loading block says it is asking the model, and the button is disabled (AC-31); `11-model-thinking.png`.
- [x] **It shows when it failed,** and the rest of the screen still works.
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). A forced model failure shows a sentence and the question fields stay editable (AC-31); `13-model-failure.png`.
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - how I checked: Automated: `node tools/ui-check.js` drives headless Chromium through every screen against the real services with a fake model (120/120 checks passed). Suggestions appear in the editable form with a notice saying they are suggestions from a model and nothing is saved until the host saves the meeting; `12-model-success.png`. The fake model was used here; the real Gemini API has not been called yet.

## The profile page and avatars

- `#/profile` has four cards: Name, Avatar, Change password (or "Set a password" for a Google-only account) and Sign-in (e-mail and ways to sign in, read only). Each card saves on its own and says what happened ("Name saved.", "Avatar saved."); errors are sentences.
- An avatar is a picture on a coloured circle, or the person's initials until they pick one. The 16 pictures are small SVG outlines drawn in the text colour; the 6 colours are the book spine colours. The picture colour is a token (`--color-on-avatar`) and `tools/contrast.js` checks it against every avatar colour (AC-79). It shows in the menu and beside "Hosted by" on club cards and the club page.
- Keyboard: every picker button is a real button (`aria-pressed`) with the same visible focus ring as the rest of the site. How I checked: `node tools/ui-check.js` (AC-80), including a check that every picker icon has a visible stroke different from its tile.
- ![Profile page at 1280 px, avatar saved](screenshots/21-profile-avatar.png)

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - what I decided and why: Dark only, no switch. The brief for this project is a dark academia reading room (walnut, parchment and brass), so a light theme would be a second design to build and check, not a toggle. Contrast is measured for the dark palette (AC-51). A visitor who needs a light page can use the browser's own colour overrides.

## Evidence

<!-- Screenshots of at least the four states of one screen, and of the model feature
     thinking and failing. A link to them is enough; they do not have to be in the repo. -->

Screenshots are in `docs/screenshots/` (names end in the width in pixels). They were taken by
`tools/ui-check.js` in headless Chromium, not in my own browser:

- Clubs list: success `04-clubs-success-1280.png` and `-380.png`, loading `03-clubs-loading.png`, empty `05-clubs-empty-380.png`, error `06-clubs-error-380.png`.
- Model feature: thinking `11-model-thinking.png`, suggestion `12-model-success.png`, failure `13-model-failure.png`.
- Host form at 768 px `10-host-form-768.png`, and a keyboard focus ring `15-focus-ring.png`.
- Calendar: grid at 1280 px `17-calendar-1280.png`, and as a list on a phone `17-calendar-380.png`.
- Open clubs with a summary, search and seats `18-clubs-rich-1280.png`; a club page with its book cover and facts `19-club-detail-rich-1280.png`.

The four states of the clubs list at 380 px, as the browser check captured them:

![Loading](screenshots/03-clubs-loading.png)
![Empty](screenshots/05-clubs-empty-380.png)
![Error](screenshots/06-clubs-error-380.png)
![Success](screenshots/04-clubs-success-380.png)

The model feature working and failing:

![Model thinking](screenshots/11-model-thinking.png)
![Model failure](screenshots/13-model-failure.png)

The shelf lists with covers, two to a row on a wide screen, and the host page with its summary:

![My shelf](screenshots/08-my-shelf-1280.png)
![Clubs I host](screenshots/09-host-list-1280.png)
