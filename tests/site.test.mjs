import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { apply } from '../scripts/sync_chrome.mjs';
import { verifyText, ed25519Available } from '../js/verifier.js';
import { SCENARIOS, failureLines } from '../js/examiner-ui.js';

const ROOT = new URL('../', import.meta.url);
const read = (name) => readFile(new URL(name, ROOT), 'utf8');
// Built from pieces so this file does not itself contain the banned words (the name ban test reads every tracked file).
const BANNED = new RegExp(['insur', 'ance|sig', 'net'].join(''), 'i');
const pages = (await readdir(ROOT)).filter((f) => f.endsWith('.html') && f !== 'app.html');

test('every public page has the shared header, footer and menu script', async () => {
  for (const page of pages) {
    const html = await read(page);
    assert.equal(apply(html, page), html, `${page} differs from scripts/sync_chrome.mjs (run it)`);
    assert.match(html, /id="nav-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="nav-links"/, page);
  }
});

test('the product page carries the confirmed framing', async () => {
  const html = await read('index.html');
  for (const text of [
    'For teams that automate stablecoin payouts',
    'A signed receipt for every sanctions check, before the money moves.',
    'Tollgate runs inside your payment flow and signs a record of which list it checked and what it decided. Your examiner verifies the records on their own machine.',
    'Try the demo', 'Request a walkthrough', '>Today<', '>With Tollgate<', 'Where this goes', 'Agent-payment integration is planned',
    'Early access for stablecoin payment teams', 'self-hosted', 'design partner',
  ]) assert.ok(html.includes(text), `missing: ${text}`);
});

test('banned words and names stay out of the public pages', async () => {
  for (const page of pages) {
    const html = await read(page);
    assert.doesNotMatch(html, BANNED, page);
    assert.doesNotMatch(html, /[–—]/, `${page} has an em or en dash`);
  }
  for (const f of ['js/examiner-ui.js', 'js/menu.js', 'js/site.js']) assert.doesNotMatch(await read(f), /[–—]/, f);
});

test('the Proof gap view is not in the workspace navigation or palette', async () => {
  assert.doesNotMatch(await read('app.html'), /<a [^>]*data-route="proofgap"/);
  assert.doesNotMatch(await read('js/ws/palette.js'), /'Proof gap'/);
});

test('the decision words are ALLOW, HOLD and BLOCK in the check and workspace labels', async () => {
  const dom = await read('js/ws/dom.js');
  assert.match(dom, /OUTCOME_LABELS = \{ ALLOW: 'ALLOW', HOLD: 'HOLD', BLOCK: 'BLOCK' \}/);
  assert.match(await read('js/check-ui.js'), /'BLOCK' : 'ALLOW'/);
});

test('the tour reaches the core flow in under two minutes', async () => {
  const html = await read('tour.html');
  const seconds = [...html.matchAll(/about (\d+) seconds/g)].map((m) => Number(m[1]));
  assert.equal(seconds.length, 5);
  assert.ok(seconds.reduce((a, b) => a + b, 0) <= 120);
});

test('the hero receipts verify, name the bundled list and match the page', async (t) => {
  const text = await read('data/hero_receipts.json');
  const file = JSON.parse(text);
  const list = JSON.parse(await read('data/ofac_crypto_addresses.json'));
  assert.equal(file.list_snapshot, list.list_digest);
  assert.deepEqual(file.receipts.map((r) => r.action.params.outcome), ['BLOCK', 'ALLOW', 'ALLOW']);
  assert.equal(file.receipts[1].action.params.amount_usd, 1000);
  const listed = list.entries.find((e) => e.address === file.receipts[0].action.params.beneficiary_address);
  assert.ok(listed, 'the BLOCK receipt names an address from the bundled list');
  if (!(await ed25519Available())) return t.skip('no Ed25519');
  assert.equal((await verifyText(text)).kind, 'pass');
});

test('every examiner scenario makes the verifier fail, and names why', async (t) => {
  if (!(await ed25519Available())) return t.skip('no Ed25519');
  const text = await read('data/hero_receipts.json');
  for (const scenario of SCENARIOS) {
    const copy = JSON.parse(text);
    scenario.apply(copy);
    const outcome = await verifyText(JSON.stringify(copy, null, 2));
    assert.equal(outcome.kind, 'fail', scenario.id);
    assert.ok(failureLines(outcome).length > 0, scenario.id);
  }
});

test('every public page reaches the tour and the check page in one click; the tour links to the vision', async () => {
  for (const page of pages) {
    const html = await read(page);
    assert.match(html, /href="tour\.html"/, page);
    assert.match(html, /href="check\.html"/, page);
  }
  assert.match(await read('tour.html'), /href="index\.html#goes"/);
  assert.match(await read('index.html'), /id="goes"/);
  assert.match(await read('features.html'), /Agent-payment integration is planned and not built/);
});
