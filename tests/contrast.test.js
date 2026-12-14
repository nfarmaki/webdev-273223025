'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { measure, ratio, luminance, readTokens, PAIRS } = require('../tools/contrast');

test('AC-51 every text colour pair in the design tokens has a contrast ratio of at least 4.5:1, and every border and focus ring at least 3:1', () => {
  const failing = measure().filter((r) => r.value < r.min).map((r) => `${r.fg} on ${r.bg} is ${r.value.toFixed(2)}:1, needs ${r.min}`);
  assert.deepEqual(failing, []);
});

test('AC-51 the contrast tool agrees with known values: black on white is 21:1, and a token missing from the file is noticed', () => {
  assert.equal(luminance('#ffffff'), 1);
  assert.equal(Math.round(ratio('#000000', '#ffffff')), 21);
  const tokens = readTokens();
  for (const [fg, bg] of PAIRS) {
    assert.ok(tokens[fg], `tokens.css has no ${fg}`);
    assert.ok(tokens[bg], `tokens.css has no ${bg}`);
  }
});

test('AC-52 the stylesheets use design tokens: no colour value is written anywhere but tokens.css', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'css', 'app.css'), 'utf8');
  assert.deepEqual(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g) ?? [], []);
  // Spacing, type sizes and radii are var(...) references too: no raw rem/px/em length in a declaration,
  // except the 1px clip trick that hides text visually while keeping it for screen readers.
  const declarations = css.split('\n').filter((l) => /^\s+[a-z-]+:/.test(l));
  const raw = declarations.map((l) => l.trim()).filter((l) => /[:\s(]-?\d*\.?\d+(px|rem|em)\b/.test(l.replace(/var\([^)]*\)/g, '')));
  assert.deepEqual(raw.filter((l) => !['width: 1px;', 'height: 1px;'].includes(l)), []);
});

test('AC-79 the avatar picture colour has at least 3:1 against each of the six avatar colours', () => {
  const rows = measure().filter((r) => r.fg === 'color-on-avatar');
  assert.deepEqual(rows.map((r) => r.bg).sort(), ['spine-0', 'spine-1', 'spine-2', 'spine-3', 'spine-4', 'spine-5']);
  const failing = rows.filter((r) => r.value < 3).map((r) => `${r.bg} is ${r.value.toFixed(2)}:1`);
  assert.deepEqual(failing, []);
});

test('AC-90 R6 the club-name links on My shelf are as tall as the touch-size token (44 px) and sit on their own line box', () => {
  const css = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'css', 'app.css'), 'utf8');
  const rules = [...css.matchAll(/(^|\})\s*([^{}]*\.shelf__title a(?![\w:-])[^{}]*)\{([^}]*)\}/g)].filter((m) => !/:(hover|focus)/.test(m[2]));
  const body = rules.map((m) => m[3]).join(';');
  assert.match(body, /min-height:\s*var\(--touch-min\)/, 'the link needs min-height: var(--touch-min)');
  assert.match(body, /display:\s*(inline-flex|inline-block|flex|block)/, 'min-height only applies to a box that is not plain inline');
  const tokens = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'css', 'tokens.css'), 'utf8');
  assert.match(tokens, /--touch-min:\s*2\.75rem/, 'the token itself stays 2.75rem (44 px at 16 px)');
});
