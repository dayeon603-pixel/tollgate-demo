/**
 * The indirect-exposure panel on features.html. Two recorded traces, one card.
 *
 * Ethereum (the default): all logic is in exposure-core.js, a port written for this page.
 * Tron: the verifier core the Tollgate repository exports (js/vendor/tollgate-verify-core.js, the same code
 * as `tollgate-verify --exposure` and verify.html), loaded only when the Tron button is first pressed.
 * This file loads the recorded files, runs the re-derivation and draws it. Every value goes in through
 * textContent, and a link is built only from a hash that matched a 0x and 64 hex digits pattern.
 */
import { formatAmount, tamperAmount, verifyExposure } from './exposure-core.js';
import { sha256Hex } from './workbench.js';

const SAMPLES = {
  eth: {
    dir: 'data/exposure/',
    files: ['evidence.json', 'output.json', 'bundle.json', 'verify.txt', 'replay.json'],
    explorerName: 'Etherscan',
    explorerTx: (hash) => `https://etherscan.io/tx/${hash}`,
    filesNote: 'These are copies of results/exposure/run1_complete/ in the research repo. The receipt’s Ed25519 signature and hash chain are not checked by this page. tollgate-verify checked them when the run was recorded:',
    sourceLabel: 'Log source recorded',
    momentLabel: 'Snapshot taken',
  },
  trx: {
    dir: 'data/exposure_tron/',
    files: ['evidence.json', 'bundle.json', 'verify.txt', 'PROVENANCE.md'],
    explorerName: 'Tronscan',
    // Tronscan addresses a transaction by its hash without the 0x.
    explorerTx: (hash) => `https://tronscan.org/#/transaction/${hash.slice(2)}`,
    filesNote: 'REAL data: copies of tests/fixtures/exposure_tron/ in the Tollgate repository, recorded with scripts/record_tron_trace.py (PROVENANCE.md says how). The receipt’s Ed25519 signature and hash chain are not checked by this page. verify.txt is what tollgate-verify prints for these files:',
    sourceLabel: 'Log source recorded (public node, no key)',
    momentLabel: 'List last confirmed',
  },
};
const SUMS_FILE = 'SHA256SUMS';
// Only a well-formed transaction hash becomes a link; anything else links nowhere.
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
const VENDOR = { noble: './vendor/tollgate-noble.js', core: './vendor/tollgate-verify-core.js' };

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

async function fetchText(dir, name) {
  const response = await fetch(`${dir}${name}`);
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

function txLink(hash, sample) {
  if (!TX_HASH.test(hash)) return el('span', { cls: 'mono', text: short(hash, HASH_HEAD, HASH_TAIL) });
  return el('a', { cls: 'fx__tx mono', text: short(hash, HASH_HEAD, HASH_TAIL), attrs: { href: sample.explorerTx(hash), target: '_blank', rel: 'noopener noreferrer', title: `${hash} on ${sample.explorerName}` } });
}

function nodeItem(address, role, label) {
  const item = el('li', { cls: `fx__node fx__node--${role}` });
  item.append(el('span', { cls: 'fx__role', text: role === 'listed' ? 'On the OFAC SDN list' : role === 'target' ? 'Screened address' : 'No label' }));
  item.append(el('code', { cls: 'mono fx__addr', text: short(address, ADDR_HEAD + 2, ADDR_TAIL), attrs: { title: address } }));
  if (label) item.append(el('span', { cls: 'fx__name', text: label }));
  return item;
}

function hopItem(transfer, sample) {
  const item = el('li', { cls: 'fx__hop' });
  item.append(el('span', { cls: 'fx__amount', text: `${pretty(transfer.amount)} ${transfer.token}` }));
  const meta = el('span', { cls: 'fx__meta' });
  meta.append(document.createTextNode(`block ${transfer.block.toLocaleString('en-US')}`), el('br'));
  const when = sample === SAMPLES.eth ? BLOCK_TIMES[transfer.block] : undefined;
  if (when) meta.append(document.createTextNode(when), el('br'));
  meta.append(txLink(transfer.tx_hash, sample));
  item.append(meta);
  return item;
}

function drawPath(derived, sample) {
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
    list.append(hopItem(path.transfers[i], sample));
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

async function drawFiles(sample, texts, sums, replay) {
  const list = $('fx-files');
  list.replaceChildren();
  for (const name of sample.files) {
    const digest = await sha256Hex(texts[name]);
    const listed = sums.get(name);
    const item = el('li');
    const href = `${sample.dir}${name}`; // bundled data file from SHA256SUMS
    const link = el('a', { cls: 'mono', text: name, attrs: { href: href } });
    const matches = listed === digest;
    item.append(link, el('code', { cls: 'mono fx__sha', text: digest }), el('span', { cls: `chip chip--xs ${matches ? 'chip--allow' : 'chip--block'}`, text: matches ? `matches ${SUMS_FILE}` : `differs from ${SUMS_FILE}` }));
    if (name === 'evidence.json' && replay) {
      const same = replay.evidence_file_sha256 === digest;
      item.append(el('span', { cls: `chip chip--xs ${same ? 'chip--allow' : 'chip--block'}`, text: same ? 'matches replay.json' : 'differs from replay.json' }));
    }
    list.append(item);
  }
}

async function loadTexts(sample) {
  const entries = await Promise.all([...sample.files, SUMS_FILE].map(async (name) => [name, await fetchText(sample.dir, name)]));
  return Object.fromEntries(entries);
}

const blocksText = (request) => `${request.from_block.toLocaleString('en-US')} to ${request.to_block.toLocaleString('en-US')}`;
const utcText = (iso) => `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;

/** What a card needs from one recorded trace: the files, the fields to show, and how to check evidence. */
async function loadEthereum() {
  const sample = SAMPLES.eth;
  const texts = await loadTexts(sample);
  const evidence = JSON.parse(texts['evidence.json']);
  const output = JSON.parse(texts['output.json']);
  const params = output.receipt.action.params;
  return {
    sample,
    texts,
    evidence,
    replay: JSON.parse(texts['replay.json']),
    sums: parseSums(texts[SUMS_FILE]),
    rid: output.receipt_id,
    params,
    source: output.diagnostics.backend.replace(/^jsonrpc:/, ''),
    moment: utcText(params.list_moment),
    firstTx: output.paths[0].transfers[0],
    verify: (current) => verifyExposure({ evidence: current, output }),
    okMessage: () => `Recorded result: ${output.status}, ${output.paths.length} path, ${output.stats.transfers_read} transfers read. The walk over the recorded logs gives the same paths, amounts and counts.`,
    failMessage: (outcome) => `Recorded result: ${output.status}, ${output.paths.length} path. The edited evidence fails ${outcome.checks.filter((c) => !c.ok).length} of ${outcome.checks.length} checks, so the recorded receipt no longer matches it.`,
  };
}

async function loadTron() {
  const sample = SAMPLES.trx;
  const [texts] = await Promise.all([loadTexts(sample), import(VENDOR.noble)]);
  const core = await import(VENDOR.core);
  const evidence = JSON.parse(texts['evidence.json']);
  const receipt = JSON.parse(texts['bundle.json']).receipts[0];
  const params = receipt.action.params;
  const result = params.result;
  const cut = result.truncation.find((t) => t.reason === 'fanout_cap')?.nodes[0];
  return {
    sample,
    texts,
    evidence,
    replay: null,
    sums: parseSums(texts[SUMS_FILE]),
    rid: receipt.receipt_id,
    params,
    source: evidence.meta.endpoint,
    moment: utcText(params.list_confirmed_at),
    firstTx: result.paths[0].transfers[0],
    async verify(current) {
      let checks;
      let derived = null;
      try {
        checks = core.checkReceiptParams(params, current).map((c) => ({ id: c.name, ok: c.ok, detail: c.detail }));
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        checks = [{ id: 'logs', ok: false, detail: error.message }];
      }
      try {
        derived = core.rederive(current)[0];
      } catch (error) {
        if (!(error instanceof Error)) throw error;
      }
      return { checks, derived, ok: checks.every((c) => c.ok) };
    },
    okMessage: () => `Recorded result: ${result.status}, ${result.paths.length} path, ${result.stats.transfers_read} transfers read. The walk over the recorded logs gives the same paths, amounts and counts.${cut ? ` The trace was cut by the fan-out cap: at one address, ${cut.unlisted_dropped} of ${cut.peers} senders were not followed, and nothing here says anything about them.` : ''}`,
    failMessage: (outcome) => `Recorded result: ${result.status}, ${result.paths.length} path. The edited evidence fails ${outcome.checks.filter((c) => !c.ok).length} of ${outcome.checks.length} checks, so the recorded receipt no longer matches it.`,
  };
}

export async function initExposure() {
  const card = $('fx-card');
  if (!card) return;
  const msg = $('fx-msg');
  const setMsg = (state, text) => {
    msg.dataset.state = state;
    msg.textContent = text;
  };
  const buttons = { eth: $('fx-s-eth'), trx: $('fx-s-trx') };
  const loaders = { eth: loadEthereum, trx: loadTron };
  const loaded = {};
  let current = 'eth';
  let tampered = false;
  let model;

  async function ensure(key) {
    if (!loaded[key]) loaded[key] = await loaders[key]();
    return loaded[key];
  }

  async function paint(key) {
    model = await ensure(key);
    current = key;
    const { sample, params } = model;
    for (const [name, button] of Object.entries(buttons)) button.setAttribute('aria-pressed', String(name === key));
    $('fx-facts-eth').hidden = key !== 'eth';
    $('fx-facts-trx').hidden = key !== 'trx';
    $('fx-rid').textContent = model.rid;
    $('fx-f-address').textContent = params.request.address;
    $('fx-f-blocks').textContent = blocksText(params.request);
    $('fx-dt-source').textContent = sample.sourceLabel;
    $('fx-f-source').textContent = model.source;
    $('fx-dt-moment').textContent = sample.momentLabel;
    $('fx-f-list').textContent = params.lists.map((l) => l.version).join(', ');
    $('fx-f-moment').textContent = model.moment;
    $('fx-f-digest').textContent = params.evidence_sha256;
    $('fx-verify-txt').textContent = model.texts['verify.txt'];
    $('fx-files-note').textContent = sample.filesNote;
    await drawFiles(sample, model.texts, model.sums, model.replay);
  }

  async function run() {
    let evidence = model.evidence;
    const note = $('fx-edit');
    const firstTx = model.firstTx;
    if (tampered) {
      const edit = tamperAmount(model.evidence, firstTx.tx_hash, TAMPER_DELTA_RAW);
      evidence = edit.evidence;
      note.hidden = false;
      note.textContent = `Edited in this page only: in the recorded log of transaction ${short(firstTx.tx_hash, HASH_HEAD, HASH_TAIL)}, the amount ${pretty(formatAmount(edit.from, USDT_DECIMALS))} USDT now reads ${pretty(formatAmount(edit.to, USDT_DECIMALS))} USDT. The files on this site and the signed receipt are not changed.`;
    } else {
      note.hidden = true;
      note.textContent = '';
    }
    const outcome = await model.verify(evidence);
    card.dataset.state = outcome.ok ? 'pass' : 'fail';
    $('fx-chip').className = `chip ${outcome.ok ? 'chip--allow' : 'chip--block'}`;
    $('fx-chip').textContent = outcome.ok ? 'Re-derives' : 'Does not re-derive';
    const hops = outcome.derived?.shortest_hops;
    $('fx-verdict').textContent = outcome.ok ? `Exposed: ${hops} hops to a listed address` : 'Does not re-derive';
    drawPath(outcome.derived, model.sample);
    drawChecks(outcome.checks);
    setMsg(outcome.ok ? 'ok' : 'error', outcome.ok ? model.okMessage() : model.failMessage(outcome));
  }

  try {
    await paint('eth');
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    setMsg('error', 'The recorded evidence did not load. Reload the page to try again.');
    $('fx-verdict').textContent = 'Evidence did not load';
    return;
  }

  const runButton = $('fx-run');
  const tamperButton = $('fx-tamper');
  const resetTamper = () => {
    tampered = false;
    tamperButton.setAttribute('aria-pressed', 'false');
    tamperButton.textContent = 'Tamper: change one amount';
  };
  async function choose(key) {
    if (key === current) return;
    card.dataset.ready = 'false';
    resetTamper();
    try {
      await paint(key);
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      setMsg('error', 'That recorded trace did not load. Reload the page to try again.');
      $('fx-verdict').textContent = 'Evidence did not load';
      return;
    }
    await run();
    card.dataset.ready = 'true';
  }
  runButton.addEventListener('click', () => void run());
  tamperButton.addEventListener('click', () => {
    tampered = !tampered;
    tamperButton.setAttribute('aria-pressed', String(tampered));
    tamperButton.textContent = tampered ? 'Undo the edit' : 'Tamper: change one amount';
    void run();
  });
  for (const key of Object.keys(buttons)) buttons[key].addEventListener('click', () => void choose(key));
  await run();
  runButton.disabled = false;
  tamperButton.disabled = false;
  for (const button of Object.values(buttons)) button.disabled = false;
  card.dataset.ready = 'true';
}
