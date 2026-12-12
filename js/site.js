/**
 * Landing page: runs the real verifier on the sample chain once and shows the measured time.
 * If the browser cannot run the check, or the check does not pass, the time is not shown.
 */
import { ed25519Available, verifyText } from './verifier.js';
import { markSvg } from './ws/icons.js';

const NAV_MARK_PX = 22;
const HERO_MARK_PX = 96;

/** The receipt-timeline mark: small in the nav, large in the hero. Both draw in once on first paint. */
function mountMarks() {
  document.getElementById('brand-mark')?.append(markSvg(document, { size: NAV_MARK_PX, animate: true, cls: 'mark--shell' }));
  document.getElementById('hero-mark')?.append(markSvg(document, { size: HERO_MARK_PX, animate: true, cls: 'mark--hero' }));
}
mountMarks();

const SAMPLE_URL = 'data/hero_receipts.json';
const HASH_CHARS = 8;
const SIG_CHARS = 16;

/** Sets the text of one element by id; a missing element is skipped. */
function setText(id, text) {
  const node = document.getElementById(id);
  if (node) node.textContent = text;
}

/** Draws the first receipt of the file and a node per receipt in the hero. Text only, no HTML strings. */
function renderHero(file) {
  const first = file.receipts[0];
  const params = first.action.params;
  const hit = first.verdict.reasons.find((r) => r.startsWith('sanctions_hit='));
  const blocked = params.outcome === 'BLOCK';
  const address = String(params.beneficiary_address);
  setText('hero-rid', first.receipt_id);
  const chip = document.getElementById('hero-chip');
  if (chip) {
    chip.textContent = params.outcome;
    chip.className = `chip ${blocked ? 'chip--block' : 'chip--allow'}`;
  }
  setText('hero-address', `${address.slice(0, 10)}…${address.slice(-8)}`);
  setText('hero-amount', `$${Number(params.amount_usd).toLocaleString('en-US')}`);
  setText('hero-entry', hit ? hit.slice('sanctions_hit='.length) : 'none');
  setText('hero-version', file.rulebook_version);
  setText('hero-print', `${file.list_snapshot.slice(0, HASH_CHARS)}…${file.list_snapshot.slice(-HASH_CHARS)}`);
  setText('hero-time', first.action.requested_at.replace('T', ' ').replace(/\.\d+Z$/, ' UTC'));
  setText('hero-sig', `${first.verdict.signature.slice(0, SIG_CHARS)}…${first.verdict.signature.slice(-HASH_CHARS)}`);
  const chain = document.getElementById('hero-chain');
  if (!chain) return;
  chain.replaceChildren();
  file.receipts.forEach((receipt, i) => {
    const isBlock = receipt.action.params.outcome === 'BLOCK';
    const node = document.createElement('li');
    node.className = 'chain__node';
    const seq = document.createElement('span');
    seq.className = 'chain__seq';
    seq.textContent = `Receipt ${i}`;
    const tag = document.createElement('span');
    tag.className = `chip ${isBlock ? 'chip--block' : 'chip--allow'} chip--xs`;
    tag.textContent = receipt.action.params.outcome;
    const hash = document.createElement('code');
    hash.className = 'mono';
    hash.textContent = `${receipt.this_hash.slice(0, HASH_CHARS)}…`;
    node.append(seq, tag, hash);
    chain.append(node);
  });
}

async function measure() {
  const status = document.getElementById('hero-status');
  const statusText = document.getElementById('hero-status-text');
  const chain = document.getElementById('hero-chain');
  try {
    const response = await fetch(SAMPLE_URL);
    if (!response.ok) return;
    const text = await response.text();
    renderHero(JSON.parse(text));
    status.dataset.state = 'running';
    statusText.textContent = 'Verifying in this browser';
    // Same order as the app: check Ed25519 support first, then time one full run.
    if (!(await ed25519Available())) {
      status.dataset.state = 'idle';
      statusText.textContent = 'Signed with the public demo key';
      return;
    }
    const startedAt = performance.now();
    const outcome = await verifyText(text);
    const elapsed = performance.now() - startedAt;
    if (outcome.kind !== 'pass') {
      status.dataset.state = 'idle';
      statusText.textContent = 'Signed with the public demo key';
      return;
    }
    status.dataset.state = 'pass';
    statusText.textContent = `Chain verified in this browser: ${outcome.receipts.length} receipts, every check passed`;
    if (chain) chain.dataset.verified = 'true';
    document.getElementById('stat-live-ms').textContent = elapsed < 0.1 ? '<0.1' : elapsed.toFixed(1);
    document.getElementById('stat-live').hidden = false;
  } catch {
    status.dataset.state = 'idle';
  }
}

void measure();

// ---- Ledger strip and inline verifier (product page) -------------------------------------------
// Both read the same sample file the hero verifies. Text only (textContent), no HTML strings.

const HASH_HEAD = 8;
const HASH_TAIL = 6;
const GENESIS_PREFIX = '00000000';
const TAMPER_INDEX = 1;
const TAMPER_AMOUNT = 9000;

/** Creates an element with a class and optional text. */
function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** "9f2e3e2e…f1c4a0" for a 64-hex hash. */
const shortHex = (hex) => `${hex.slice(0, HASH_HEAD)}…${hex.slice(-HASH_TAIL)}`;

/** Draws one card per receipt in the sample file, with each prev_hash matched to the hash before it. */
function renderLedger(file) {
  const strip = document.getElementById('tg-ledger');
  if (!strip || !Array.isArray(file?.receipts)) return;
  strip.textContent = '';
  file.receipts.forEach((receipt, index) => {
    const params = receipt.action?.params ?? {};
    const blocked = String(params.outcome ?? '') === 'BLOCK';
    const card = el('li', 'tg-rc');
    const head = el('div', 'tg-rc__head');
    head.append(el('span', 'tg-rc__id', `Receipt ${receipt.seq}`), el('span', `chip chip--xs ${blocked ? 'chip--block' : 'chip--allow'}`, blocked ? 'BLOCK' : 'ALLOW'));
    const fields = el('dl', 'tg-rc__fields');
    const row = (label, value, cls = '') => {
      const wrap = el('div', cls);
      wrap.append(el('dt', '', label), el('dd', '', value));
      fields.append(wrap);
    };
    const address = String(params.beneficiary_address ?? '');
    row('Address', `${address.slice(0, 8)}…${address.slice(-6)}`, 'tg-rc__mono');
    row('Amount', `$${Number(params.amount_usd ?? 0).toLocaleString('en-US')}`);
    row('Checked at', String(receipt.action?.requested_at ?? '').replace('T', ' ').replace('Z', ' UTC'));
    const isGenesis = String(receipt.prev_hash).startsWith(GENESIS_PREFIX);
    row('Previous hash', isGenesis ? 'None, first receipt' : shortHex(receipt.prev_hash), `tg-rc__mono${isGenesis ? '' : ` tg-hash tg-hash--${index - 1}`}`);
    row('This hash', shortHex(receipt.this_hash), `tg-rc__mono tg-hash tg-hash--${index}`);
    card.append(head, fields, el('p', 'tg-rc__sig', 'Signed with Ed25519, public demo key'));
    strip.append(card);
  });
  document.getElementById('tg-ledger-empty')?.setAttribute('hidden', '');
}

/** The inline verifier: runs the real check on the sample, or on a copy with one amount changed. */
function mountInlineVerifier(text) {
  const out = document.getElementById('tg-check-out');
  const runButton = document.getElementById('tg-check-run');
  const tamperButton = document.getElementById('tg-check-tamper');
  if (!out || !runButton || !tamperButton) return;
  const show = (state, lead, detail) => {
    out.dataset.state = state;
    out.textContent = '';
    out.append(el('p', 'tg-check__lead', lead), el('p', 'tg-check__detail', detail));
  };
  const run = async (tampered) => {
    runButton.disabled = true;
    tamperButton.disabled = true;
    try {
      let input = text;
      if (tampered) {
        const file = JSON.parse(text);
        file.receipts[TAMPER_INDEX].action.params.amount_usd = TAMPER_AMOUNT;
        input = JSON.stringify(file, null, 2);
      }
      const startedAt = performance.now();
      const outcome = await verifyText(input);
      const ms = (performance.now() - startedAt).toFixed(1);
      if (outcome.kind === 'pass') {
        const checks = outcome.receipts.reduce((n, r) => n + r.checks.length, 0);
        show('pass', `Verified. All ${outcome.receipts.length} receipts check out.`, `${checks} checks in ${ms} ms, in this browser.`);
      } else if (outcome.kind === 'fail') {
        const bad = outcome.receipts.find((r) => r.failed.length);
        show('fail', `Receipt ${bad ? bad.index : TAMPER_INDEX} fails.`, bad?.failed[0]?.message ?? 'A check did not pass.');
      } else {
        show('idle', 'This browser cannot run the check.', 'It needs Ed25519 in Web Crypto.');
      }
    } finally {
      runButton.disabled = false;
      tamperButton.disabled = false;
    }
  };
  runButton.addEventListener('click', () => { void run(false); });
  tamperButton.addEventListener('click', () => { void run(true); });
  runButton.disabled = false;
  tamperButton.disabled = false;
}

async function mountSampleTools() {
  try {
    const response = await fetch(SAMPLE_URL);
    if (!response.ok) return;
    const text = await response.text();
    renderLedger(JSON.parse(text));
    if (await ed25519Available()) mountInlineVerifier(text);
  } catch {
    // The page is complete without these; the hero says what it could check.
  }
}

void mountSampleTools();
