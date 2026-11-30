// Design system checks: the icon sprite file, object types, tokens, fonts, palette results, motion switch.
// Run with: node --test tests/
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { ICON_GRID, ICON_STROKE, ICONS, OBJECTS, ROUTE_KIND, spriteFile } from '../js/ws/icons.js';
import { buildResults, GO_TO, matches } from '../js/ws/palette.js';
import { motionOff } from '../js/ws/motion.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(`${root}${path}`, 'utf8');
const tokens = read('css/tokens.css');

test('icons: icons/sprite.svg is exactly what icons.js builds (run scripts/build_sprite.mjs after an edit)', () => {
  assert.equal(read('icons/sprite.svg'), spriteFile());
});

test('icons: one spec, 16 px grid and a 1.5 px stroke with round caps', () => {
  assert.equal(ICON_GRID, 16);
  assert.equal(ICON_STROKE, 1.5);
  const file = spriteFile();
  assert.match(file, /stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/);
  for (const [name, paths] of Object.entries(ICONS)) {
    assert.ok(paths.length > 0 && paths.every((d) => /^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/.test(d)), `${name} has plain path data`);
  }
});

test('objects: eight kinds, each with an icon in the sprite and a colour and tint in both themes', () => {
  assert.equal(Object.keys(OBJECTS).length, 8);
  const dark = tokens.slice(tokens.indexOf(":root[data-theme='dark']"));
  for (const o of Object.values(OBJECTS)) {
    assert.ok(ICONS[o.icon], `${o.label} icon exists`);
    for (const part of [tokens.slice(0, tokens.indexOf(":root[data-theme='dark']")), dark]) {
      assert.match(part, new RegExp(`--o-${o.token}:\\s*#`), `${o.label} colour`);
      assert.match(part, new RegExp(`--o-${o.token}-t:`), `${o.label} tint`);
    }
  }
  for (const [route, kind] of Object.entries(ROUTE_KIND)) assert.ok(OBJECTS[kind], `${route} maps to a known kind`);
});

test('tokens: the spec colours, motion tokens and fonts are in place', () => {
  for (const hex of ['#0b3b40', '#0f4a50', '#f3f6f6', '#0e7c7b', '#10232a', '#1b7f4c', '#9a6700', '#b42318', '#2d5bd1', '#3b5bdb', '#0f766e', '#6d4acd', '#b7791f', '#9d174d', '#475569', '#0369a1', '#5b6b73']) {
    assert.ok(tokens.toLowerCase().includes(hex), `${hex} is a token`);
  }
  for (const hex of ['#07262a', '#0a3338', '#0f1c1f', '#15262a', '#223a3f', '#e7eff0', '#3fb9b5']) assert.ok(tokens.toLowerCase().includes(hex), `${hex} is a dark token`);
  assert.match(tokens, /--ease: cubic-bezier\(0\.16, 1, 0\.3, 1\)/);
  assert.match(tokens, /--t-fast: 150ms/);
  assert.match(tokens, /--t: 220ms/);
  assert.match(tokens, /--t-slow: 300ms/);
  const urls = [...tokens.matchAll(/url\('\.\.\/(fonts\/[^']+)'\)/g)].map((m) => m[1]);
  assert.equal(urls.length, 6);
  for (const url of urls) assert.ok(existsSync(`${root}${url}`), `${url} exists`);
  assert.ok(existsSync(`${root}fonts/LICENSE-ibm-plex-sans.txt`) && existsSync(`${root}fonts/LICENSE-ibm-plex-mono.txt`));
  assert.match(read('fonts/README.md'), /5\.2\.5/);
  assert.match(tokens, /:root\[data-motion='off'\]/);
  assert.match(tokens, /prefers-reduced-motion: reduce/);
});

test('csp: every page allows fonts from its own origin only', () => {
  for (const page of readdirSync(root).filter((f) => f.endsWith('.html'))) {
    const csp = read(page).match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/)?.[1] ?? '';
    assert.match(csp, /font-src 'self'(;|$)/, page);
  }
});

test('glyphs: no emoji, arrow or pictograph characters stand in for icons (scripts/find_glyphs.py)', (t) => {
  const run = spawnSync('python3', [`${root}scripts/find_glyphs.py`], { encoding: 'utf8' });
  if (run.error) { t.skip('python3 is not available'); return; }
  assert.equal(run.stdout.trim(), '', run.stdout);
});

test('palette: matches() needs every word; Go to lists every route; receipts and addresses come from the workspace', () => {
  assert.ok(matches('Receipt explorer', 'rec expl'));
  assert.ok(!matches('Receipt explorer', 'rec alert'));
  const none = buildResults('', { ws: null, actions: {}, go: () => {} });
  assert.equal(none[0].section, 'Go to');
  assert.equal(none[0].items.length, GO_TO.length);
  assert.ok(none.find((s) => s.section === 'Actions'));
  const ws = {
    ledger: { entries: [{ receipt: { receipt_id: 'rcpt:u12', action: { type: 'stablecoin_payment_screen' } } }, { receipt: { receipt_id: 'rcpt:u13', action: { type: 'case_action' } } }] },
    txs: [{ address: '0xAbC123' }, { address: '0xAbC123' }, { address: '0xdef' }],
    versions: [{ id: 'v1', label: 'List v1', real: false }],
  };
  const found = buildResults('u1', { ws, actions: {}, go: () => {} });
  assert.deepEqual(found.find((s) => s.section === 'Receipts').items.map((i) => i.label), ['u13', 'u12']);
  const addr = buildResults('abc', { ws, actions: {}, go: () => {} }).find((s) => s.section === 'Addresses');
  assert.equal(addr.items.length, 1, 'an address is listed once');
  assert.equal(buildResults('zzzz', { ws, actions: {}, go: () => {} }).some((s) => s.section === 'Receipts'), false);
  assert.ok(buildResults('list v1', { ws, actions: {}, go: () => {} }).some((s) => s.section === 'List versions'));
});

test('motion: off for data-motion off or reduce and for the reduced-motion preference, on otherwise', () => {
  const win = (mode, reduced) => ({ document: { documentElement: { dataset: { motion: mode } } }, matchMedia: () => ({ matches: reduced }) });
  assert.equal(motionOff(win('off', false)), true);
  assert.equal(motionOff(win('reduce', false)), true);
  assert.equal(motionOff(win('auto', true)), true);
  assert.equal(motionOff(win('auto', false)), false);
  assert.equal(motionOff(null), true, 'with no window nothing animates');
});
