/**
 * Logic of the instant address check, with no DOM so tests can run it in Node.
 *
 * It reads a pasted address (addr.js), matches it exactly against the bundled OFAC SDN list,
 * signs the decision with the published demo key through workbench.js (the same code the Get started
 * flow uses) and chains it to the visitor's earlier checks, which are kept in localStorage. The
 * existing verifier (verifier.js) checks the result. Matching is exact on the address: no name or
 * fuzzy matching, and nothing leaves the browser.
 */
import { KINDS, buildIndex, matchKey, readAddress } from './addr.js';
import { appendReceipt, emptyChain, packageName, packageText, prepareList, signingAvailable } from './workbench.js';
import { verifyText } from './verifier.js';

export const STORAGE_KEY = 'tollgate.instant-check.v1';
/** A visitor's chain starts over past this many receipts, so the stored file stays small. */
export const MAX_CHAIN_RECEIPTS = 200;
/**
 * A well-formed Bitcoin address that is not on the list: the first address ever created, in the
 * genesis block. Tests assert it stays off the bundled list.
 */
export const CLEAN_EXAMPLE = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa';
const EXAMPLE_KINDS = ['evm', 'tron', 'btc'];

/**
 * Builds everything the check needs from the bundled list file.
 *
 * Args: text, the exact text of data/ofac_crypto_addresses.json.
 * Returns: { meta, index, entries, fileSha256 }.
 * Raises: Error when the list file is incomplete (see prepareList).
 */
export async function prepareCheck(text) {
  const list = JSON.parse(text);
  const prepared = await prepareList(list, text);
  return { meta: prepared.meta, fileSha256: prepared.fileSha256, entries: list.entries, index: buildIndex(list.entries) };
}

/**
 * Screens what a person pasted.
 *
 * Args: raw, the text in the box; check, the result of prepareCheck.
 * Returns: { ok: true, address, label, notes, outcome, matches } with outcome "BLOCK" or "ALLOW", or
 *   { ok: false, error }. An address on another chain, which this page cannot checksum, is still
 *   matched exactly: if it is on the list it is a BLOCK, otherwise it is refused as unsupported.
 */
export async function screenInput(raw, check) {
  const read = await readAddress(raw);
  if (read.ok) {
    const matches = check.index.get(read.key) ?? [];
    return { ok: true, address: read.address, label: read.label, notes: read.notes, outcome: matches.length ? 'BLOCK' : 'ALLOW', matches };
  }
  const text = typeof raw === 'string' ? raw.trim() : '';
  const exact = text ? check.index.get(matchKey(text)) : undefined;
  if (exact?.length) {
    const chain = exact[0].chain;
    return { ok: true, address: text, label: `${chain} address`, notes: ['Matched exactly; this page does not checksum this chain'], outcome: 'BLOCK', matches: exact };
  }
  return read;
}

/**
 * One real example per supported kind, taken from the list itself, plus one clean address.
 *
 * Returns: [{ address, label, listed, name }] in a stable order.
 */
export async function pickExamples(check) {
  const out = [];
  for (const kind of EXAMPLE_KINDS) {
    for (const entry of check.entries) {
      const read = await readAddress(entry.address);
      if (read.ok && read.kind === kind) {
        out.push({ address: entry.address, label: KINDS[kind], listed: true, name: entry.name });
        break;
      }
    }
  }
  out.push({ address: CLEAN_EXAMPLE, label: 'Not listed', listed: false, name: '' });
  return out;
}

/** The first line of a match for display: name and programs. More entries on the same address are counted. */
export function describeMatch(matches) {
  const [first] = matches;
  return { name: first.name, uid: first.uid, chain: first.chain, programs: first.programs ?? [], more: matches.length - 1 };
}

function readStored(storage) {
  try {
    return storage.getItem(STORAGE_KEY);
  } catch (error) {
    if (error instanceof DOMException) return null;
    throw error;
  }
}

/**
 * Loads the visitor's earlier checks. A stored chain is used only if it was made against the list
 * now bundled and the verifier passes it; anything else (edited, damaged, an older list) starts a
 * new chain.
 *
 * Args: storage, a localStorage-like object or null; meta, the list provenance.
 * Returns: { chain, restarted } where restarted is true when stored data was dropped.
 */
export async function loadChain(storage, meta) {
  const fresh = emptyChain(meta);
  const stored = storage ? readStored(storage) : null;
  if (!stored) return { chain: fresh, restarted: false };
  try {
    const parsed = JSON.parse(stored);
    if (parsed?.list_snapshot === meta.list_digest && Array.isArray(parsed.receipts) && parsed.receipts.length <= MAX_CHAIN_RECEIPTS) {
      const outcome = await verifyText(stored);
      if (outcome.kind === 'pass') return { chain: parsed, restarted: false };
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  return { chain: fresh, restarted: true };
}

/**
 * Keeps a chain in storage.
 *
 * Returns: true when it was saved, false when storage is blocked or full (the chain still works for this tab).
 */
export function saveChain(storage, chain) {
  if (!storage) return false;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(chain));
    return true;
  } catch (error) {
    if (error instanceof DOMException) return false;
    throw error;
  }
}

/** Forgets the stored checks. */
export function clearChain(storage) {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch (error) {
    if (!(error instanceof DOMException)) throw error;
  }
}

/**
 * Signs a screening result and chains it after the visitor's earlier checks.
 *
 * Args: chain, from loadChain (changed in place, or replaced when it is full); meta; result, from
 *   screenInput; now, the Date of the check.
 * Returns: { chain, receipt, rolledOver } where chain is the one now in force.
 */
export async function recordCheck(chain, meta, result, now = new Date()) {
  const rolledOver = chain.receipts.length >= MAX_CHAIN_RECEIPTS;
  const active = rolledOver ? emptyChain(meta) : chain;
  const receipt = await appendReceipt(active, meta, { address: result.address, amount: null, outcome: result.outcome, matches: result.matches }, now);
  return { chain: active, receipt, rolledOver };
}

/**
 * Runs the site's verifier on a chain up to and including one receipt.
 *
 * Args: chain; seq, the receipt's sequence number.
 * Returns: the verifier's outcome object (kind "pass", "fail", "unsupported", ...).
 */
export function verifyReceiptAt(chain, seq) {
  return verifyText(packageText({ ...chain, receipts: chain.receipts.slice(0, seq + 1) }));
}

export { packageName, packageText, signingAvailable };
