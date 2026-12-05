/**
 * The indirect-exposure panel on features.html. All logic is in exposure-core.js; this file loads the
 * recorded files, runs the re-derivation and draws it. Every value goes in through textContent, and a
 * link is built only from a hash that matched a 0x and 64 hex digits pattern.
 */
import { formatAmount, tamperAmount, verifyExposure } from './exposure-core.js';
import { sha256Hex } from './workbench.js';

const DATA_DIR = 'data/exposure/';
const FILES = ['evidence.json', 'output.json', 'bundle.json', 'verify.txt', 'replay.json'];
const SUMS_FILE = 'SHA256SUMS';
const ETHERSCAN_TX = 'https://etherscan.io/tx/';
// Only a well-formed transaction hash becomes a link; anything else links nowhere.
const etherscanTx = (hash) => (/^0x[0-9a-fA-F]{64}$/.test(hash) ? `${ETHERSCAN_TX}${hash}` : '#');
const TX_HASH = /^0x[0-9a-f]{64}$/;
const TAMPER_DELTA_RAW = 1_000_000n; // one USDT at 6 decimals
const USDT_DECIMALS = 6;
const HASH_HEAD = 10;
const HASH_TAIL = 6;
const ADDR_HEAD = 6;
const ADDR_TAIL = 4;
/**
 * Block times, copied from results/exposure/README.md in the research repo (eth_getBlockByNumber, read once,
 * outside the tracer). The evidence file holds no timestamps, so the page shows these as recorded and does not
 * re-derive them.
 */
const BLOCK_TIMES = { 14526605: '2022-04-05 14:55:57 UTC', 14526866: '2022-04-05 15:54:10 UTC' };
const CHECK_LABELS = { evidence_digest: 'Evidence digest', request: 'Request', lists: 'List entries', logs: 'Logs', result: 'Result' };

const $ = (id) => document.getElementById(id);
const short = (text, head, tail) => (text.length > head + tail + 1 ? `${text.slice(0, head)}…${text.slice(-tail)}` : text);

function el(tag, { cls, text, attrs } = {}) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attrs ?? {})) node.setAttribute(name, value);
  return node;
}

/** "358003.000000" to "358,003". Trailing zeros of the fraction are dropped. */
function pretty(amount) {
  const [whole, frac = ''] = amount.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const trimmed = frac.replace(/0+$/, '');
  return trimmed ? `${grouped}.${trimmed}` : grouped;
}

async function fetchText(name) {
  const response = await fetch(`${DATA_DIR}${name}`);
  if (!response.ok) throw new Error(`${name} returned ${response.status}`);
  return response.text();
}

function parseSums(text) {
  const out = new Map();
  for (const line of text.split('\n')) {
    const m = line.match(/^([0-9a-f]{64}) {2}(\S+)$/);
    if (m) out.set(m[2], m[1]);
  }
  return out;
}

function txLink(hash) {
  if (!TX_HASH.test(hash)) return el('span', { cls: 'mono', text: short(hash, HASH_HEAD, HASH_TAIL) });
  return el('a', { cls: 'fx__tx mono', text: short(hash, HASH_HEAD, HASH_TAIL), attrs: { href: etherscanTx(hash), target: '_blank', rel: 'noopener noreferrer', title: `${hash} on Etherscan` } });
}

function nodeItem(address, role, label) {
  const item = el('li', { cls: `fx__node fx__node--${role}` });
  item.append(el('span', { cls: 'fx__role', text: role === 'listed' ? 'On the OFAC SDN list' : role === 'target' ? 'Screened address' : 'No label' }));
  item.append(el('code', { cls: 'mono fx__addr', text: short(address, ADDR_HEAD + 2, ADDR_TAIL), attrs: { title: address } }));
  if (label) item.append(el('span', { cls: 'fx__name', text: label }));
  return item;
}

function hopItem(transfer) {
  const item = el('li', { cls: 'fx__hop' });
  item.append(el('span', { cls: 'fx__amount', text: `${pretty(transfer.amount)} ${transfer.token}` }));
  const meta = el('span', { cls: 'fx__meta' });
  meta.append(document.createTextNode(`block ${transfer.block.toLocaleString('en-US')}`), el('br'));
  const when = BLOCK_TIMES[transfer.block];
  if (when) meta.append(document.createTextNode(when), el('br'));
  meta.append(txLink(transfer.tx_hash));
  item.append(meta);
  return item;
}

function drawPath(derived) {
  const list = $('fx-path');
  list.replaceChildren();
  const path = derived?.paths[0];
  if (!path) {
    list.append(el('li', { cls: 'fx__none', text: 'No path re-derives from these logs.' }));
    return;
  }
  const [first, ...rest] = path.nodes;
  list.append(nodeItem(first, 'listed', `${path.listed_on[0].entry_name} (${path.listed_on[0].list_id.toUpperCase().replace('_', ' ')})`));
  rest.forEach((address, i) => {
    list.append(hopItem(path.transfers[i]));
    list.append(nodeItem(address, i === rest.length - 1 ? 'target' : 'middle', ''));
  });
}

function drawChecks(checks) {
  const list = $('fx-checks');
  list.replaceChildren();
  for (const c of checks) {
    const item = el('li', { cls: 'fx__check' });
    item.dataset.ok = String(c.ok);
    item.append(el('span', { cls: `chip chip--xs ${c.ok ? 'chip--allow' : 'chip--block'}`, text: c.ok ? 'Pass' : 'Fail' }));
    const body = el('span', { cls: 'fx__check-body' });
    body.append(el('strong', { text: CHECK_LABELS[c.id] ?? c.id }), el('span', { cls: 'fx__check-detail', text: c.detail }));
    item.append(body);
    list.append(item);
  }
}

async function drawFiles(texts, sums, replay) {
  const list = $('fx-files');
  list.replaceChildren();
  for (const name of FILES) {
    const digest = await sha256Hex(texts[name]);
    const listed = sums.get(name);
    const item = el('li');
    const href = `${DATA_DIR}${name}`; // bundled data file from SHA256SUMS
    const link = el('a', { cls: 'mono', text: name, attrs: { href: href } });
    const matches = listed === digest;
    item.append(link, el('code', { cls: 'mono fx__sha', text: digest }), el('span', { cls: `chip chip--xs ${matches ? 'chip--allow' : 'chip--block'}`, text: matches ? `matches ${SUMS_FILE}` : `differs from ${SUMS_FILE}` }));
    if (name === 'evidence.json') {
      const same = replay.evidence_file_sha256 === digest;
      item.append(el('span', { cls: `chip chip--xs ${same ? 'chip--allow' : 'chip--block'}`, text: same ? 'matches replay.json' : 'differs from replay.json' }));
    }
    list.append(item);
  }
}

export async function initExposure() {
  const card = $('fx-card');
  if (!card) return;
  const msg = $('fx-msg');
  const setMsg = (state, text) => {
    msg.dataset.state = state;
    msg.textContent = text;
  };
  let texts;
  try {
    const entries = await Promise.all([...FILES, SUMS_FILE].map(async (name) => [name, await fetchText(name)]));
    texts = Object.fromEntries(entries);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    setMsg('error', 'The recorded evidence did not load. Reload the page to try again.');
    $('fx-verdict').textContent = 'Evidence did not load';
    return;
  }
  const evidence = JSON.parse(texts['evidence.json']);
  const output = JSON.parse(texts['output.json']);
  const replay = JSON.parse(texts['replay.json']);
  const sums = parseSums(texts[SUMS_FILE]);
  const params = output.receipt.action.params;
  const path = output.paths[0];
  const firstTx = path.transfers[0];
  let tampered = false;

  $('fx-rid').textContent = output.receipt_id;
  $('fx-f-address').textContent = params.request.address;
  $('fx-f-blocks').textContent = `${params.request.from_block.toLocaleString('en-US')} to ${params.request.to_block.toLocaleString('en-US')}`;
  $('fx-f-source').textContent = output.diagnostics.backend.replace(/^jsonrpc:/, '');
  $('fx-f-list').textContent = params.lists.map((l) => l.version).join(', ');
  $('fx-f-moment').textContent = `${params.list_moment.slice(0, 10)} ${params.list_moment.slice(11, 19)} UTC`;
  $('fx-f-digest').textContent = params.evidence_sha256;
  $('fx-verify-txt').textContent = texts['verify.txt'];
  await drawFiles(texts, sums, replay);

  async function run() {
    let current = evidence;
    const note = $('fx-edit');
    if (tampered) {
      const edit = tamperAmount(evidence, firstTx.tx_hash, TAMPER_DELTA_RAW);
      current = edit.evidence;
      note.hidden = false;
      note.textContent = `Edited in this page only: in the recorded log of transaction ${short(firstTx.tx_hash, HASH_HEAD, HASH_TAIL)}, the amount ${pretty(formatAmount(edit.from, USDT_DECIMALS))} USDT now reads ${pretty(formatAmount(edit.to, USDT_DECIMALS))} USDT. The files on this site and the signed receipt are not changed.`;
    } else {
      note.hidden = true;
      note.textContent = '';
    }
    const outcome = await verifyExposure({ evidence: current, output });
    card.dataset.state = outcome.ok ? 'pass' : 'fail';
    $('fx-chip').className = `chip ${outcome.ok ? 'chip--allow' : 'chip--block'}`;
    $('fx-chip').textContent = outcome.ok ? 'Re-derives' : 'Does not re-derive';
    const hops = outcome.derived?.shortest_hops;
    $('fx-verdict').textContent = outcome.ok ? `Exposed: ${hops} hops to a listed address` : 'Does not re-derive';
    drawPath(outcome.derived);
    drawChecks(outcome.checks);
    setMsg(outcome.ok ? 'ok' : 'error', outcome.ok
      ? `Recorded result: ${output.status}, ${output.paths.length} path, ${output.stats.transfers_read} transfers read. The walk over the recorded logs gives the same paths, amounts and counts.`
      : `Recorded result: ${output.status}, ${output.paths.length} path. The edited evidence fails ${outcome.checks.filter((c) => !c.ok).length} of ${outcome.checks.length} checks, so the recorded receipt no longer matches it.`);
  }

  const runButton = $('fx-run');
  const tamperButton = $('fx-tamper');
  runButton.addEventListener('click', () => void run());
  tamperButton.addEventListener('click', () => {
    tampered = !tampered;
    tamperButton.setAttribute('aria-pressed', String(tampered));
    tamperButton.textContent = tampered ? 'Undo the edit' : 'Tamper: change one amount';
    void run();
  });
  await run();
  runButton.disabled = false;
  tamperButton.disabled = false;
  card.dataset.ready = 'true';
}
