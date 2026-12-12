/**
 * The wallet-ownership panel on features.html. All logic is in wallet-core.js and eth-sig.js; this file
 * reads the buttons, asks an injected wallet to sign if the visitor chooses that, and draws the result.
 * Every value goes in through textContent. No request is made except loading this site's own OFAC list.
 */
import { SignatureError, checksumAddress, normalizeAddress } from './eth-sig.js';
import { prepareCheck } from './check-core.js';
import { LIST_URL, rulebookVersion } from './workbench.js';
import { TEST_KEY, editedAfterSigning, messageToHex, newChallenge, signWithTestKey, verifyOwnership } from './wallet-core.js';

const USER_REJECTED = 4001;
const SIG_HEAD = 22;
const SIG_TAIL = 8;
const HASH_HEAD = 18;
const HASH_TAIL = 8;
const STEP_LABELS = { template: 'Challenge text', recover: 'Signature', match: 'Address', eip55: 'EIP-55', time: 'Lifetime' };

const $ = (id) => document.getElementById(id);
const short = (text, head, tail) => (text.length > head + tail + 1 ? `${text.slice(0, head)}…${text.slice(-tail)}` : text);

function el(tag, { cls, text } = {}) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** A wallet's own error (EIP-1193) carries a numeric code and a message. Anything else is a bug and is rethrown. */
function walletMessage(error) {
  if (error !== null && typeof error === 'object' && typeof error.code === 'number') {
    return error.code === USER_REJECTED ? 'You declined the request in your wallet.' : `The wallet refused: ${String(error.message ?? error.code)}`;
  }
  throw error;
}

export async function initWallet() {
  const card = $('wp-card');
  if (!card) return;
  const msg = $('wp-msg');
  const idleMsg = msg.textContent;
  const setMsg = (state, text) => {
    msg.dataset.state = state;
    msg.textContent = text;
  };
  const buttons = ['wp-wallet', 'wp-testkey', 'wp-new', 'wp-edit', 'wp-again'].map($);
  const [walletButton, testButton, newButton, editButton, againButton] = buttons;
  const provider = typeof window.ethereum?.request === 'function' ? window.ethereum : null;
  let check = null;
  let challenge = null;
  let signature = null;
  let signer = '-';
  let busy = false;

  const syncButtons = () => {
    walletButton.disabled = busy || check === null || provider === null;
    testButton.disabled = busy || check === null;
    newButton.disabled = busy || check === null;
    editButton.disabled = busy || signature === null;
    againButton.disabled = busy || signature === null;
  };

  function drawChallenge() {
    $('wp-message').textContent = challenge.message;
    $('wp-rid').textContent = `workspace ${challenge.workspace_id}`;
  }

  function resetResult() {
    signature = null;
    signer = '-';
    card.dataset.state = 'idle';
    $('wp-chip').className = 'chip chip--neutral';
    $('wp-chip').textContent = 'Not signed';
    $('wp-verdict').textContent = 'Not signed yet';
    $('wp-checks').replaceChildren();
    for (const id of ['wp-f-sig', 'wp-f-hash', 'wp-f-recovered', 'wp-f-screen', 'wp-f-signer']) $(id).textContent = '-';
  }

  function freshChallenge(address) {
    challenge = newChallenge({ address, now: new Date() });
    resetResult();
    drawChallenge();
  }

  async function verify(forChallenge) {
    const outcome = await verifyOwnership({ challenge: forChallenge, signature, now: new Date(), check });
    card.dataset.state = outcome.verified ? 'pass' : 'fail';
    $('wp-chip').className = `chip ${outcome.verified ? 'chip--allow' : 'chip--block'}`;
    $('wp-chip').textContent = outcome.verified ? 'Verified' : 'Not verified';
    $('wp-verdict').textContent = outcome.verified ? 'Ownership verified' : 'Ownership not verified';
    const list = $('wp-checks');
    list.replaceChildren();
    for (const s of outcome.steps) {
      const item = el('li', { cls: 'fx__check' });
      item.dataset.ok = String(s.ok);
      const body = el('span', { cls: 'fx__check-body' });
      body.append(el('strong', { text: STEP_LABELS[s.id] ?? s.id }), el('span', { cls: 'fx__check-detail', text: s.detail }));
      item.append(el('span', { cls: `chip chip--xs ${s.ok ? 'chip--allow' : 'chip--block'}`, text: s.ok ? 'Pass' : 'Fail' }), body);
      list.append(item);
    }
    $('wp-f-sig').textContent = short(signature, SIG_HEAD, SIG_TAIL);
    $('wp-f-sig').title = signature;
    $('wp-f-hash').textContent = short(`0x${outcome.digest}`, HASH_HEAD, HASH_TAIL);
    $('wp-f-hash').title = `0x${outcome.digest}`;
    $('wp-f-recovered').textContent = outcome.recovered ? checksumAddress(outcome.recovered) : 'none';
    const screen = outcome.screening;
    $('wp-f-screen').textContent = !screen ? 'Not screened' : !screen.ok ? screen.error : screen.outcome === 'BLOCK' ? `BLOCK: listed as ${screen.matches[0].name}` : 'ALLOW: not on the list';
    $('wp-f-signer').textContent = signer;
    setMsg(outcome.verified ? 'ok' : 'error', outcome.verified
      ? 'The signature recovers to the address in the challenge, inside its lifetime. Nothing was sent anywhere.'
      : 'This proof does not hold. See which check failed.');
  }

  async function signAndVerify(produce, label) {
    busy = true;
    syncButtons();
    try {
      signature = await produce();
      signer = label;
      await verify(challenge);
    } finally {
      busy = false;
      syncButtons();
    }
  }

  testButton.addEventListener('click', () => {
    if (signature !== null || challenge.address.toLowerCase() !== TEST_KEY.address.toLowerCase()) freshChallenge(TEST_KEY.address);
    void signAndVerify(() => signWithTestKey(challenge.message), 'Public test key (Hardhat account 0)');
  });
  walletButton.addEventListener('click', () => {
    void (async () => {
      busy = true;
      syncButtons();
      try {
        const accounts = await provider.request({ method: 'eth_requestAccounts' });
        const address = normalizeAddress(String(accounts[0]));
        freshChallenge(address);
        signature = await provider.request({ method: 'personal_sign', params: [messageToHex(challenge.message), address] });
        signer = 'Your wallet (window.ethereum personal_sign)';
        await verify(challenge);
      } catch (error) {
        if (error instanceof SignatureError) setMsg('error', error.message);
        else setMsg('error', walletMessage(error));
        resetResult();
      } finally {
        busy = false;
        syncButtons();
      }
    })();
  });
  newButton.addEventListener('click', () => {
    freshChallenge(challenge.address);
    setMsg('idle', idleMsg);
    syncButtons();
  });
  editButton.addEventListener('click', () => {
    void (async () => {
      const edited = editedAfterSigning(challenge);
      $('wp-message').textContent = edited.message;
      await verify(edited);
    })();
  });
  againButton.addEventListener('click', () => {
    void (async () => {
      drawChallenge();
      await verify(challenge);
    })();
  });

  $('wp-wallet-note').textContent = provider
    ? 'A wallet is available in this browser. It will ask you to sign the text. Signing sends no transaction and costs no fee.'
    : 'No wallet found in this browser, so that button is off. The public test key below does the same check.';
  try {
    const response = await fetch(LIST_URL);
    if (!response.ok) throw new Error(`List file returned ${response.status}`);
    check = await prepareCheck(await response.text());
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    setMsg('error', 'The OFAC list did not load, so this panel is off. Reload the page to try again.');
    return;
  }
  $('wp-f-list').textContent = `OFAC SDN list published ${check.meta.publish_date}, version ${rulebookVersion(check.meta)}, ${check.meta.address_count.toLocaleString('en-US')} digital currency addresses`;
  freshChallenge(TEST_KEY.address);
  syncButtons();
  card.dataset.ready = 'true';
}
