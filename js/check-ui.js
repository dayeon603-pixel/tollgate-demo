/**
 * The instant address check on the product page and on check.html. All logic is in check-core.js;
 * this file reads the form and draws the result. Every value goes in through textContent.
 */
import {
  clearChain,
  describeMatch,
  loadChain,
  packageName,
  packageText,
  pickExamples,
  prepareCheck,
  recordCheck,
  saveChain,
  screenInput,
  signingAvailable,
  verifyReceiptAt,
} from './check-core.js';
import { LIST_URL, rulebookVersion } from './workbench.js';
import { markSvg } from './ws/icons.js';

const $ = (id) => document.getElementById(id);
const NAV_MARK_PX = 22;
const STRIP_LENGTH = 5;
const HASH_HEAD = 10;
const HASH_TAIL = 6;
const SIG_HEAD = 16;
const SHOW_DELAY_MS = 0;
const NODE_HASH = 8;
const NONE = 'None';

const short = (hex, head = HASH_HEAD, tail = HASH_TAIL) => (hex.length > head + tail + 1 ? `${hex.slice(0, head)}…${hex.slice(-tail)}` : hex);

/** "10/21/2026" to "Oct 21, 2026". */
function dateLabel(publishDate) {
  const [month, day, year] = publishDate.split('/').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return Number.isNaN(date.getTime()) ? publishDate : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** "2026-12-05 09:41:07 UTC" */
function timeLabel(iso) {
  return `${iso.slice(0, 10)} ${iso.slice(11, 19)} UTC`;
}

function el(tag, { cls, text, attrs } = {}) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  for (const [name, value] of Object.entries(attrs ?? {})) node.setAttribute(name, value);
  return node;
}

function mountBrandMark() {
  const slot = $('brand-mark');
  if (slot && !slot.firstChild) slot.append(markSvg(document, { size: NAV_MARK_PX, animate: true, cls: 'mark--shell' }));
}

function localStore() {
  try {
    return window.localStorage;
  } catch (error) {
    if (error instanceof DOMException) return null;
    throw error;
  }
}

async function init() {
  mountBrandMark();
  const form = $('ck-form');
  if (!form) return;
  const input = $('ck-input');
  const goButton = $('ck-go');
  const msg = $('ck-msg');
  const card = $('ck-card');
  const verifyButton = $('ck-verify');
  const downloadButton = $('ck-download');
  const clearButton = $('ck-clear');
  const verifyOut = $('ck-verify-out');
  const storage = localStore();
  const idleMessage = msg.textContent;

  let check = null;
  let chain = null;
  let shown = null; // the receipt on screen
  let canSign = false;
  let busy = false;
  let lastText = '';

  const setMsg = (state, text) => {
    msg.dataset.state = state;
    msg.textContent = text;
  };

  function renderChain() {
    const list = $('ck-chain');
    list.replaceChildren();
    const receipts = chain.receipts.slice(-STRIP_LENGTH);
    for (const receipt of receipts) {
      const blocked = receipt.verdict.decision === 'DENY';
      const item = el('li', { cls: `ck__node${shown && shown.seq === receipt.seq ? ' is-current' : ''}` });
      item.append(
        el('span', { cls: 'ck__node-seq', text: `#${receipt.seq + 1}` }),
        el('span', { cls: `chip chip--xs ${blocked ? 'chip--block' : 'chip--allow'}`, text: blocked ? 'BLOCK' : 'ALLOW' }),
        el('code', { cls: 'mono', text: `${receipt.this_hash.slice(0, NODE_HASH)}…` }),
      );
      list.append(item);
    }
    const count = chain.receipts.length;
    $('ck-history-line').textContent = count
      ? `${count} ${count === 1 ? 'check' : 'checks'} chained in this browser${storage ? '' : ' (storage is blocked, so this lasts until you close the tab)'}.`
      : 'No checks yet.';
    clearButton.disabled = count === 0;
  }

  function renderResult(result, receipt) {
    const blocked = result.outcome === 'BLOCK';
    card.dataset.state = blocked ? 'block' : 'allow';
    $('ck-chip').className = `chip ${blocked ? 'chip--block' : 'chip--allow'}`;
    $('ck-chip').textContent = blocked ? 'BLOCK' : 'ALLOW';
    $('ck-verdict').textContent = blocked ? 'BLOCK: on the list' : 'ALLOW: not on the list';
    $('ck-rid').textContent = receipt ? `${receipt.receipt_id}, sequence ${receipt.seq}` : 'not signed';
    $('ck-f-address').textContent = result.address;
    $('ck-f-type').textContent = result.label;
    if (blocked) {
      const m = describeMatch(result.matches);
      $('ck-f-name').textContent = `${m.name}${m.more ? ` (+${m.more} more ${m.more === 1 ? 'entry' : 'entries'})` : ''}, uid ${m.uid}`;
      $('ck-f-program').textContent = m.programs.length ? m.programs.join(', ') : 'Not stated';
      $('ck-f-listed').textContent = 'Not in the SDN data file';
    } else {
      $('ck-f-name').textContent = NONE;
      $('ck-f-program').textContent = NONE;
      $('ck-f-listed').textContent = 'Not listed';
    }
    $('ck-f-time').textContent = receipt ? timeLabel(receipt.verdict.decided_at) : timeLabel(new Date().toISOString());
    $('ck-f-version').textContent = rulebookVersion(check.meta);
    $('ck-f-published').textContent = dateLabel(check.meta.publish_date);
    $('ck-f-sig').textContent = receipt ? `sig ${short(receipt.verdict.signature, SIG_HEAD, 8)}` : 'No receipt: this browser cannot sign Ed25519';
    $('ck-f-hash').textContent = receipt ? `hash ${short(receipt.this_hash)}, prev ${receipt.prev_hash.replace(/^0{64}$/, 'genesis').slice(0, HASH_HEAD)}${receipt.seq ? '…' : ''}` : '-';
    $('ck-demo').hidden = !receipt;
    verifyButton.disabled = !receipt;
    downloadButton.disabled = !receipt;
    verifyOut.dataset.state = 'idle';
    verifyOut.textContent = receipt ? 'Press Verify to run the site verifier on your chain up to this receipt.' : 'Signing is off in this browser, so there is nothing to verify. The verdict above is still correct.';
    // Replay the arrival animation (it is switched off under reduced motion in CSS).
    card.classList.remove('is-new');
    void card.offsetWidth;
    card.classList.add('is-new');
  }

  async function run(raw) {
    if (!check || busy) return;
    const text = raw.trim();
    busy = true;
    const result = await screenInput(raw, check);
    if (!result.ok) {
      setMsg('error', result.error);
      input.setAttribute('aria-invalid', 'true');
      busy = false;
      return;
    }
    input.removeAttribute('aria-invalid');
    let receipt = null;
    let notice = result.notes.join('. ');
    if (canSign) {
      const recorded = await recordCheck(chain, check.meta, result);
      chain = recorded.chain;
      receipt = recorded.receipt;
      if (recorded.rolledOver) notice = `${notice}. Your history reached its limit, so a new chain started`;
      if (!saveChain(storage, chain)) notice = `${notice}. Storage is blocked, so this chain lasts until you close the tab`;
    }
    shown = receipt;
    lastText = text;
    renderResult(result, receipt);
    renderChain();
    setMsg('ok', `${result.label}. ${notice}.`);
    busy = false;
  }

  function sync() {
    const has = input.value.trim().length > 0;
    goButton.disabled = !check || !has;
    if (!has) {
      input.removeAttribute('aria-invalid');
      setMsg('idle', idleMessage);
    } else if (msg.dataset.state === 'error') {
      setMsg('idle', idleMessage);
      input.removeAttribute('aria-invalid');
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void run(input.value);
  });
  input.addEventListener('input', sync);
  // Pasting an address checks it at once; typing waits for Enter.
  input.addEventListener('paste', () => {
    setTimeout(() => {
      sync();
      if (input.value.trim()) void run(input.value);
    }, SHOW_DELAY_MS);
  });

  verifyButton.addEventListener('click', async () => {
    if (!shown) return;
    verifyButton.disabled = true;
    verifyOut.dataset.state = 'running';
    verifyOut.textContent = 'Verifying in this browser.';
    const startedAt = performance.now();
    const outcome = await verifyReceiptAt(chain, shown.seq);
    const ms = performance.now() - startedAt;
    verifyButton.disabled = false;
    if (outcome.kind === 'pass') {
      verifyOut.dataset.state = 'pass';
      verifyOut.textContent = `Verified: signature, signer, payment fingerprint, hash and chain link all hold for ${outcome.receipts.length} ${outcome.receipts.length === 1 ? 'receipt' : 'receipts'} (${ms < 0.1 ? '<0.1' : ms.toFixed(1)} ms). The key is the public demo key.`;
    } else if (outcome.kind === 'fail') {
      verifyOut.dataset.state = 'fail';
      const first = outcome.receipts.find((r) => r.failed.length);
      verifyOut.textContent = `Failed: ${first ? first.failed[0].message : outcome.fileProblems[0]}`;
    } else {
      verifyOut.dataset.state = 'idle';
      verifyOut.textContent = 'This browser could not run the check, so there is no verdict.';
    }
  });

  downloadButton.addEventListener('click', () => {
    if (!shown) return;
    const blob = new Blob([packageText(chain)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = el('a', { attrs: { href: url, download: packageName(chain) } });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  clearButton.addEventListener('click', async () => {
    clearChain(storage);
    ({ chain } = await loadChain(null, check.meta));
    shown = null;
    card.dataset.state = 'idle';
    renderChain();
    verifyButton.disabled = true;
    downloadButton.disabled = true;
    $('ck-demo').hidden = true;
    $('ck-chip').className = 'chip chip--neutral';
    $('ck-chip').textContent = 'Waiting';
    $('ck-verdict').textContent = 'Waiting for an address';
    $('ck-rid').textContent = 'none yet';
    for (const id of ['address', 'type', 'name', 'program', 'listed', 'time', 'version', 'published', 'sig', 'hash']) $(`ck-f-${id}`).textContent = '-';
    verifyOut.dataset.state = 'idle';
    verifyOut.textContent = 'The verifier runs in this browser, with no network.';
    setMsg('idle', 'History cleared. Your next check starts a new chain.');
  });

  // Load the list, then the visitor's earlier checks.
  try {
    const response = await fetch(LIST_URL);
    if (!response.ok) throw new Error(`List file returned ${response.status}`);
    check = await prepareCheck(await response.text());
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    $('ck-list-line').textContent = 'The OFAC list did not load, so checking is off. Reload the page to try again.';
    setMsg('error', 'The OFAC list did not load.');
    return;
  }
  canSign = await signingAvailable();
  const loaded = await loadChain(storage, check.meta);
  chain = loaded.chain;
  $('ck-list-line').textContent = `OFAC SDN list published ${dateLabel(check.meta.publish_date)}, ${check.meta.address_count.toLocaleString('en-US')} digital currency addresses. Downloaded ${check.meta.fetched_at.slice(0, 10)}. Version ${rulebookVersion(check.meta)}.`;
  if (loaded.restarted) setMsg('idle', 'Your earlier checks could not be reused, so a new chain started.');
  if (!canSign) setMsg('idle', 'This browser cannot sign Ed25519. You still get the verdict, but no receipt.');

  const examples = $('ck-examples');
  for (const example of await pickExamples(check)) {
    const item = el('li');
    const button = el('button', { cls: 'ck__ex', attrs: { type: 'button', 'data-listed': String(example.listed) } });
    button.append(el('span', { cls: 'ck__ex-label', text: example.label }), el('code', { cls: 'mono', text: short(example.address, 8, 6) }));
    button.title = example.listed ? `${example.name}, on the OFAC list` : 'A valid address that is not on the list';
    button.addEventListener('click', () => {
      input.value = example.address;
      sync();
      input.focus({ preventScroll: true });
      void run(example.address);
    });
    item.append(button);
    examples.append(item);
  }
  renderChain();
  goButton.disabled = input.value.trim().length === 0;
  form.dataset.ready = 'true';
}

void init();
