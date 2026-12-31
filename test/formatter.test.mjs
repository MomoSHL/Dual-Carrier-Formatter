import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const {
  normalizeBasic,
  normalize,
  formatDate,
  getPreviousWeekday,
  parseGermanDate,
} = require(path.join(REPO_ROOT, 'main.user.js'));

test('normalizeBasic handles line breaks, |||, literal \\n, and <br>', () => {
  assert.equal(normalizeBasic(null), '');
  assert.equal(
    normalizeBasic('  A\r\n|||B\\nC<br/>D   \n\n\n\nE  '),
    'A\n\nB\nC\nD\n\nE'
  );
});

test('normalize assigns weekday dates DST-safely and stays idempotent', () => {
  // Week of spring DST transition in Europe/Berlin (2026-03-30 is Monday right after DST jump)
  const monday = new Date(2026, 2, 30);
  const input = 'montag: Setup|||Dienstag: Tests|||- mittwoch: Review|||Freitag 03.04.2026, Abgabe';
  const once = normalize(input, { monday, now: new Date(2026, 2, 30) });
  assert.equal(
    once,
    'Montag 30.03.2026: Setup\nDienstag 31.03.2026: Tests\n- Mittwoch 1.04.2026: Review\nFreitag 3.04.2026 Abgabe'
  );
  const twice = normalize(once, { monday, now: new Date(2026, 2, 30) });
  assert.equal(twice, once);
});

test('normalize replaces {{PREV_WORKDAY}} and standalone 2025 without touching full dates', () => {
  // Monday 2026-03-30 -> previous workday is Friday 2026-03-27
  const now = new Date(2026, 2, 30);
  assert.equal(formatDate(getPreviousWeekday(now)), '27.03.2026');
  const out = normalize('Stand: {{PREV_WORKDAY}} / 2025 / 01.09.2025', {
    monday: new Date(2026, 2, 30),
    now,
  });
  assert.equal(out, 'Stand: 27.03.2026 / 27.03.2026 / 01.09.2025');
});

test('parseGermanDate validates calendar dates strictly', () => {
  const d = parseGermanDate('06.04.2026');
  assert.equal(d.getFullYear(), 2026);
  assert.equal(d.getMonth(), 3);
  assert.equal(d.getDate(), 6);
  assert.equal(parseGermanDate('31.02.2026'), null);
  assert.equal(parseGermanDate('invalid'), null);
});

test('userscript headers, observer disconnect, and LICENSE privacy checks', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'main.user.js'), 'utf8');
  assert.ok(!src.includes('forceFullPageRender'), 'forceFullPageRender must be removed');
  assert.ok(!src.includes('refs/heads/main'), 'update/download URLs must not track movable main');
  assert.ok(src.includes('refs/tags/v4.4.0/main.user.js'), 'update/download URLs must be tag-pinned');
  assert.ok(src.includes('mo.disconnect()'), 'MutationObserver must disconnect on success/timeout');
  assert.ok(src.includes('lab.textContent = label'), 'Carrier label must not be empty');
  assert.ok(!src.includes(';;'), 'No stray double semicolon');

  const lic = fs.readFileSync(path.join(REPO_ROOT, 'LICENSE'), 'utf8');
  assert.ok(lic.includes('Copyright (c) 2025 MomoSHL'), 'LICENSE must use handle');
});
