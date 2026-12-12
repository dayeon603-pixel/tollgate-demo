/**
 * "Check a full bundle": the verifier of every layer, in the Verify receipts view.
 *
 * The checks are the Tollgate command line's, run in this browser by the same code (the vendored
 * core under js/vendor, exported from the Tollgate repository): signature, hash, chain and binding,
 * replay against a rulebook, hybrid Ed25519 and ML-DSA-65 under pinned keys, the transparency log and
 * its witnesses, two-person clearance, wallet-ownership proofs and sealed Travel Rule records. This
 * file only reads files, calls run() and draws what it returns. It makes no request except for the
 * sample files of this site. Every value shown goes through textContent.
 *
 * Labelling: the sample bundle is made up and says so, and so does the line beside the pins that
 * sit next to its files. Files a visitor opens are labelled as theirs: this page cannot tell where
 * they came from.
 */
import './vendor/tollgate-noble.js';
import { run } from './vendor/tollgate-verify-core.js';
import { icon } from './ws/dom.js';
import { sha256Hex } from './workbench.js';

const SAMPLE_DIR = 'data/layers_sample/';
const MAX_FILE_BYTES = 5_000_000;
/** File names an engine export uses, and the input each one fills. */
const ROLE_BY_NAME = {
  'bundle.json': 'bundle',
  'rulebook.json': 'rulebook',
  'pq_signatures.json': 'pqSignatures',
  'pq_keys.json': 'pqKeys',
  'transparency.json': 'transparency',
  'witness_policy.json': 'witnesses',
  'prior_head.json': 'priorHead',
  'approvers.json': 'approvers',
  'vault.json': 'vault',
};
const ROLE_LABELS = {
  bundle: 'Receipts',
  rulebook: 'Rulebook (replay)',
  pqSignatures: 'ML-DSA signatures',
  pqKeys: 'Pinned ML-DSA keys',
  transparency: 'Transparency file',
  witnesses: 'Witness policy',
  priorHead: 'Earlier tree head',
  approvers: 'Approver registry',
  vault: 'Sealed records',
};
const SAMPLE_FILES = [...Object.keys(ROLE_BY_NAME), 'log_keys.json'];
const SAMPLE_LABEL = 'Sample data. The payments, names and keys are made up. The two log keys that pin the tree head are published beside the files here, which a real examiner must never accept: a pin has to come from the issuer by another channel.';
const YOURS_LABEL = 'Your files. They are read in this browser and not uploaded. This page cannot tell where they came from, and a key taken from the issuer’s own export pins nothing.';
const TONE = { ok: 'good', bad: 'bad', warn: 'warn', wait: 'neutral' };

const $ = (id) => document.getElementById(id);

function el(tag, { cls, text, attrs, kids } = {}) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attrs ?? {})) node.setAttribute(name, value);
  if (kids) node.append(...kids.filter(Boolean));
  return node;
}

const chip = (text, tone, title) => el('span', { cls: `chip chip--${TONE[tone] ?? tone}`, text, attrs: title ? { title } : {} });
const blank = (value) => (typeof value === 'string' && value.trim() === '' ? null : value);

const state = { files: {}, names: {}, sample: false, tampered: false, busy: false };

/** The issuer keys typed or filled in, split on spaces, commas and new lines; null when empty. */
function signerList(text) {
  const t = text.trim();
  return t === '' ? null : t.split(/[\s,]+/).filter(Boolean);
}

function inputs() {
  const text = (role) => blank(state.files[role]) ?? null;
  return {
    bundle: state.files.bundle ?? '',
    rulebook: text('rulebook'),
    pqSignatures: text('pqSignatures'),
    pqKeys: text('pqKeys'),
    transparency: text('transparency'),
    witnesses: text('witnesses'),
    priorHead: text('priorHead'),
    approvers: text('approvers'),
    vault: text('vault') === null ? [] : [state.files.vault],
    logKey: blank($('ly-logkey').value.trim()),
    signers: signerList($('ly-signer').value),
    logPqKey: blank($('ly-logpq').value.trim()),
    requireHybrid: $('ly-hybrid').checked,
    requireSealedPii: $('ly-pii').checked,
  };
}

function renderFiles() {
  const list = $('ly-files');
  list.replaceChildren(
    ...Object.entries(ROLE_LABELS).map(([role, label]) => {
      const have = typeof state.files[role] === 'string';
      return el('li', { cls: have ? '' : 'muted', kids: [el('span', { text: `${label}: ` }), el('span', { cls: 'mono', text: have ? state.names[role] ?? 'loaded' : 'none' })] });
    }),
  );
  $('ly-label').textContent = state.sample ? SAMPLE_LABEL : YOURS_LABEL;
  $('ly-label').dataset.kind = state.sample ? 'sample' : 'yours';
  $('ly-check').disabled = state.busy || typeof state.files.bundle !== 'string';
  $('ly-tamper').hidden = !state.sample;
  $('ly-tamper').disabled = state.busy || !state.sample;
  $('ly-clear').disabled = state.busy || Object.keys(state.files).length === 0;
}

function setBanner(stateName, lead, detail, iconName) {
  const box = $('ly-result');
  box.dataset.state = stateName;
  box.replaceChildren(
    el('p', { cls: 'banner__lead', kids: [iconName && icon(iconName), el('span', { text: lead })] }),
    detail && el('p', { cls: 'banner__detail', text: detail }),
  );
}

function checkChips(c) {
  const cell = (label, kind, title) => chip(label, kind, title);
  return [
    cell('Signature', c.signatureOk ? 'ok' : 'bad', c.signatureDetail),
    cell('Hash', c.hashOk ? 'ok' : 'bad', c.hashDetail),
    cell('Chain', c.chainOk ? 'ok' : 'bad', c.chainDetail),
    cell('Bound', c.boundOk ? 'ok' : 'bad', c.boundDetail),
    cell('Replay', c.replayOk === true ? 'ok' : c.replayOk === false ? 'bad' : 'wait', c.replayDetail),
    cell('Wallet', c.walletState === 'pass' ? 'ok' : c.walletState === 'fail' ? 'bad' : 'wait', c.walletDetail),
    cell('Hybrid', c.pqState === 'pass' ? 'ok' : c.pqState === 'fail' ? 'bad' : c.pqState === 'unpinned' ? 'warn' : 'wait', c.pqDetail),
    cell('Clearance', ['pass', 'rejected'].includes(c.clearanceState) ? 'ok' : c.clearanceState === 'fail' ? 'bad' : c.clearanceState === 'unchecked' ? 'warn' : 'wait', c.clearanceDetail),
    cell('Request id', c.idempotencyState === 'pass' ? 'ok' : c.idempotencyState === 'fail' ? 'bad' : 'wait', c.idempotencyDetail),
  ];
}

function receiptTable(result) {
  const head = el('tr', { attrs: { role: 'row' }, kids: ['Seq', 'Receipt', 'Decision', 'Checks', 'Result'].map((label) => el('th', { text: label, attrs: { scope: 'col', role: 'columnheader' } })) });
  const body = el('tbody', { attrs: { role: 'rowgroup' } });
  result.receipts.forEach((c, i) => {
    const r = result.bundle.receipts[i];
    const outcome = r.action.params.outcome ?? r.verdict.decision;
    const status = !c.allOk ? chip('Failed', 'bad') : c.unchecked.length ? chip(`Passed, ${c.unchecked.length} not checked`, 'warn', c.unchecked.join(', ')) : chip('Passed', 'good');
    body.append(el('tr', { attrs: { role: 'row' }, kids: [
      el('td', { text: String(c.seq), cls: 'num' }),
      el('td', { cls: 'mono', text: c.receipt_id.replace('rcpt:', '') }),
      el('td', { kids: [el('span', { cls: `decision decision--${outcome === 'ALLOW' ? 'allow' : outcome === 'BLOCK' ? 'block' : 'other'}`, text: outcome })] }),
      el('td', { kids: [el('span', { cls: 'ly-chips', kids: checkChips(c) })] }),
      el('td', { kids: [status] }),
    ] }));
  });
  const table = el('table', { cls: 'grid', attrs: { role: 'table', 'aria-label': 'Receipts in the bundle' } });
  table.append(el('thead', { attrs: { role: 'rowgroup' }, kids: [head] }), body);
  return el('div', { cls: 'tablewrap', kids: [table] });
}

function failures(result) {
  const items = [];
  result.receipts.forEach((c) => {
    const add = (label, ok, detail) => { if (!ok) items.push(`${c.receipt_id}, ${label}: ${detail}`); };
    add('signature', c.signatureOk, c.signatureDetail);
    add('hash', c.hashOk, c.hashDetail);
    add('chain', c.chainOk, c.chainDetail);
    add('binding', c.boundOk, c.boundDetail);
    add('replay', c.replayOk !== false, c.replayDetail);
    add('wallet proof', c.walletOk, c.walletDetail);
    add('hybrid signature', c.pqOk, c.pqDetail);
    add('clearance', c.clearanceOk, c.clearanceDetail);
    add('request id', c.idempotencyOk, c.idempotencyDetail);
  });
  return items;
}

const STALE_TEXT = 'An input changed. The result below is for the earlier inputs: press Check again to run it on these.';

/** The result on screen no longer matches the inputs: say so, next to it. */
function markStale() {
  if ($('ly-result').dataset.state === 'idle') return;
  $('ly-stale').textContent = STALE_TEXT;
  $('ly-stale').hidden = false;
}

function clearStale() {
  $('ly-stale').hidden = true;
  $('ly-stale').textContent = '';
}

function draw(result) {
  clearStale();
  const out = $('ly-out');
  if (result.exit === 2) {
    setBanner('fail', 'This input cannot be read, so nothing was verified.', result.lines.join(' '), 'cross');
    out.replaceChildren();
    return;
  }
  const detail = `${result.passed} of ${result.total} receipts verified. Exit code ${result.exit}, as the command line returns it.`;
  if (result.exit === 0) setBanner('pass', 'PASS. Every check that was called for ran and passed.', detail, 'check');
  else if (result.exit === 3) setBanner('caveat', `${result.overall}. That is not a pass.`, `${detail} Nothing failed, but ${result.unchecked} check(s) could not run for want of a pinned input: a hybrid key, a log key, a witness policy, an earlier head, an approver registry or a sealed-record file.`, 'alert');
  else setBanner('fail', 'FAIL. At least one check failed.', detail, 'cross');
  const nodes = [receiptTable(result)];
  const problems = failures(result);
  if (result.rulebook.state === false) problems.unshift(`rulebook: ${result.rulebook.detail}`);
  for (const s of result.side) {
    if (s.state === false) problems.push(s.line);
  }
  if (problems.length) nodes.push(el('ul', { cls: 'plain ly-problems', kids: problems.map((p) => el('li', { text: p })) }));
  const side = result.side.filter((s) => s.state !== false);
  if (side.length) {
    nodes.push(el('h3', { text: 'Log, witnesses, sealed records' }));
    nodes.push(el('ul', { cls: 'plain', kids: side.map((s) => el('li', { kids: [chip(s.state === null ? 'Not checked' : 'Passed', s.state === null ? 'warn' : 'good'), el('span', { text: ` ${s.line}` })] })) }));
  }
  const scope = result.lines.find((line) => line.startsWith('checked: ')) ?? '';
  nodes.push(el('p', { cls: 'field__hint', kids: [el('strong', { text: 'What ran. ' }), el('span', { text: scope.replace(/^checked: /, '') })] }));
  nodes.push(el('details', { cls: 'ly-report', kids: [el('summary', { text: 'Report text, the same lines the command line prints' }), el('pre', { text: result.lines.join('\n') })] }));
  out.replaceChildren(...nodes);
}

function check() {
  if (typeof state.files.bundle !== 'string') return;
  let result;
  try {
    result = run(inputs());
  } catch {
    setBanner('crashed', 'Something went wrong while checking, so nothing was verified.', null, 'alert');
    $('ly-out').replaceChildren();
    return;
  }
  draw(result);
}

async function readSample() {
  const sums = new Map();
  const listing = await fetch(`${SAMPLE_DIR}SHA256SUMS`);
  if (!listing.ok) throw new Error('the sample checksums did not load');
  for (const line of (await listing.text()).split('\n')) {
    const m = /^([0-9a-f]{64})\s+(\S+)$/.exec(line.trim());
    if (m) sums.set(m[2], m[1]);
  }
  const files = {};
  for (const name of SAMPLE_FILES) {
    const res = await fetch(`${SAMPLE_DIR}${name}`);
    if (!res.ok) throw new Error(`${name} did not load`);
    const text = await res.text();
    if ((await sha256Hex(text)) !== sums.get(name)) throw new Error(`${name} does not match SHA256SUMS`);
    files[name] = text;
  }
  return files;
}

async function useSample() {
  state.busy = true;
  renderFiles();
  setBanner('loading', 'Loading the sample bundle.', null, null);
  try {
    const files = await readSample();
    state.files = {};
    state.names = {};
    for (const [name, role] of Object.entries(ROLE_BY_NAME)) {
      state.files[role] = files[name];
      state.names[role] = name;
    }
    const pins = JSON.parse(files['log_keys.json']);
    $('ly-logkey').value = pins.log_key;
    $('ly-logpq').value = pins.log_pq_key;
    $('ly-signer').value = JSON.parse(files['bundle.json']).receipts[0].verdict.authorizer_id;
    $('ly-hybrid').checked = true;
    $('ly-pii').checked = true;
    state.sample = true;
    state.tampered = false;
    state.busy = false;
    renderFiles();
    check();
  } catch (error) {
    state.busy = false;
    renderFiles();
    setBanner('crashed', 'The sample bundle did not load, so nothing was verified.', error.message, 'alert');
    $('ly-out').replaceChildren();
  }
}

function tamper() {
  if (!state.sample) return;
  const doc = JSON.parse(state.files.bundle);
  const target = doc.receipts.find((r) => r.receipt_id === 'rcpt:p2') ?? doc.receipts[0];
  target.action.params.amount_usd = (target.action.params.amount_usd ?? 0) + 1;
  state.files.bundle = JSON.stringify(doc, null, 2);
  state.tampered = true;
  check();
}

async function openFiles(fileList) {
  markStale();
  const picked = [...fileList];
  const unknown = [];
  if (state.sample) {
    state.files = {};
    state.names = {};
    $('ly-logkey').value = '';
    $('ly-logpq').value = '';
    $('ly-signer').value = '';
    $('ly-hybrid').checked = false;
    $('ly-pii').checked = false;
  }
  state.sample = false;
  for (const file of picked) {
    const role = ROLE_BY_NAME[file.name];
    if (!role) { unknown.push(file.name); continue; }
    if (file.size > MAX_FILE_BYTES) { unknown.push(`${file.name} (over ${MAX_FILE_BYTES / 1_000_000} MB)`); continue; }
    state.files[role] = await file.text();
    state.names[role] = file.name;
  }
  renderFiles();
  if (unknown.length) setBanner('neutral', `Not used: ${unknown.join(', ')}. Name the files as the engine exports them: ${Object.keys(ROLE_BY_NAME).join(', ')}.`, null, null);
  else if (typeof state.files.bundle === 'string') check();
  else setBanner('neutral', 'Add bundle.json, the receipts, to check them.', null, null);
}

function clearAll() {
  clearStale();
  state.files = {};
  state.names = {};
  state.sample = false;
  state.tampered = false;
  for (const id of ['ly-logkey', 'ly-logpq', 'ly-signer']) $(id).value = '';
  for (const id of ['ly-hybrid', 'ly-pii']) $(id).checked = false;
  $('ly-out').replaceChildren();
  setBanner('idle', 'Open a bundle, or check the sample, to run every layer.', null, null);
  renderFiles();
}

/** Wires the card. Safe to call once, after the Verify receipts view is in the page. */
export function initLayers() {
  if (!$('ly-card')) return;
  $('ly-sample').addEventListener('click', useSample);
  $('ly-check').addEventListener('click', check);
  $('ly-tamper').addEventListener('click', tamper);
  $('ly-clear').addEventListener('click', clearAll);
  $('ly-files-input').addEventListener('change', (event) => { openFiles(event.target.files); event.target.value = ''; });
  for (const id of ['ly-signer', 'ly-logkey', 'ly-logpq']) $(id).addEventListener('input', () => { $('ly-check').disabled = typeof state.files.bundle !== 'string'; markStale(); });
  for (const id of ['ly-hybrid', 'ly-pii']) $(id).addEventListener('change', markStale);
  clearAll();
}
