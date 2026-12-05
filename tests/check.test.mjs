// Unit tests for the instant address check: normalisation, list match, receipt round trip, tamper, malformed input.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { keccak256Hex } from '../js/keccak.js';
import { base58CheckDecode, bech32Valid, eip55Valid, matchKey, readAddress } from '../js/addr.js';
import {
  CLEAN_EXAMPLE, MAX_CHAIN_RECEIPTS, STORAGE_KEY, clearChain, describeMatch, loadChain, pickExamples, prepareCheck,
  recordCheck, saveChain, screenInput, verifyReceiptAt,
} from '../js/check-core.js';
import { packageText } from '../js/workbench.js';
import { verifyText } from '../js/verifier.js';

const listText = await readFile(new URL('../data/ofac_crypto_addresses.json', import.meta.url), 'utf8');
const list = JSON.parse(listText);
const check = await prepareCheck(listText);
const FIXED = new Date('2026-12-05T10:00:00.000Z');
const enc = (s) => new TextEncoder().encode(s);

/** A localStorage stand-in. */
function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, String(v)), removeItem: (k) => void map.delete(k), map };
}

test('keccak256 matches the published vectors', () => {
  assert.equal(keccak256Hex(new Uint8Array()), 'c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470');
  assert.equal(keccak256Hex(enc('abc')), '4e03657aea45a94fc7d47ba826c8d667c0d1e6e33a64a036ec44f58fa12d6c45');
  assert.equal(keccak256Hex(new Uint8Array(200).fill(0x61)).length, 64, 'input longer than one block');
});

test('EVM: lower case, upper case and valid EIP-55 are accepted and normalised to lower case', async () => {
  const eip = '0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed';
  assert.equal(eip55Valid(eip), true);
  for (const form of [eip, eip.toLowerCase(), `0x${eip.slice(2).toUpperCase()}`, `0X${eip.slice(2).toLowerCase()}`, `  ${eip}\n`]) {
    const r = await readAddress(form);
    assert.equal(r.ok, true, form);
    assert.equal(r.address, eip.toLowerCase());
    assert.equal(r.kind, 'evm');
  }
});

test('EVM: a wrong EIP-55 case is refused, and so is a wrong length or a non-hex digit', async () => {
  assert.equal((await readAddress('0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAEd')).ok, false);
  assert.match((await readAddress('0x1234')).error, /wrong length/);
  assert.match((await readAddress(`0x${'g'.repeat(40)}`)).error, /wrong length|other characters/);
});

test('Tron: base58check accepts a real address and refuses one changed character', async () => {
  const tron = 'TNrX2FwrHKoo4XACGkmSzqeK4pdnKYn6Z7';
  const ok = await readAddress(tron);
  assert.deepEqual([ok.ok, ok.kind, ok.address], [true, 'tron', tron]);
  const bad = await readAddress('TNrX2FwrHKoo4XACGkmSzqeK4pdnKYn6Z8');
  assert.equal(bad.ok, false);
  assert.match(bad.error, /Tron/);
  assert.equal(await base58CheckDecode('0OIl'), null, 'characters outside the base58 alphabet');
});

test('Bitcoin: P2PKH, P2SH, bech32 and bech32m validate; case is kept for base58 and folded for bech32', async () => {
  assert.equal((await readAddress(CLEAN_EXAMPLE)).kind, 'btc');
  assert.equal((await readAddress('3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy')).ok, true);
  const bech = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';
  assert.equal((await readAddress(bech.toUpperCase())).address, bech);
  assert.equal(bech32Valid('bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0'), true, 'bech32m, witness v1');
  assert.equal(bech32Valid(`${bech.slice(0, -1)}p`), false, 'bad checksum');
  assert.match((await readAddress(`bc1Qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq`)).error, /mixes both/);
  // A base58 address with changed case is a different address, so it must not match its original.
  assert.notEqual(matchKey(CLEAN_EXAMPLE), matchKey(CLEAN_EXAMPLE.toLowerCase()));
});

test('every EVM, Tron and Bitcoin address on the bundled list passes its own checksum', async () => {
  const supported = new Set(['ETH', 'USDT', 'USDC', 'ARB', 'BSC', 'ETC', 'XBT', 'BSV', 'BCH', 'TRX']);
  let seen = 0;
  for (const entry of list.entries) {
    const r = await readAddress(entry.address);
    if (r.ok) seen++;
    else assert.ok(!/^0x|^T|^1|^3|^bc1/.test(entry.address) || !supported.has(entry.chain) || entry.chain === 'BCH', `${entry.chain} ${entry.address}: ${r.error}`);
  }
  assert.ok(seen > 1000);
});

test('malformed input gets a plain message and is never screened', async () => {
  const cases = ['', '   ', 'hello world', 'x'.repeat(200), '0x', 'T123', '1111', 'bc1', 'ethereum', '0x1234 0x5678', '<script>alert(1)</script>'];
  for (const text of cases) {
    const r = await screenInput(text, check);
    assert.equal(r.ok, false, JSON.stringify(text));
    assert.ok(typeof r.error === 'string' && r.error.length > 10, text);
  }
  assert.equal((await screenInput(undefined, check)).ok, false);
});

test('list match: listed addresses of each kind BLOCK with name, uid and program; clean address ALLOWs', async () => {
  for (const ex of (await pickExamples(check)).filter((e) => e.listed)) {
    const r = await screenInput(ex.address, check);
    assert.equal(r.outcome, 'BLOCK', ex.address);
    const m = describeMatch(r.matches);
    assert.ok(m.name && m.uid && m.programs.length > 0, ex.address);
  }
  const clean = await screenInput(CLEAN_EXAMPLE, check);
  assert.deepEqual([clean.ok, clean.outcome, clean.matches.length], [true, 'ALLOW', 0]);
  assert.equal(check.entries.some((e) => e.address === CLEAN_EXAMPLE), false, 'the clean example stays off the list');
});

test('list match ignores case for EVM only: a listed EVM address in any case blocks, a base58 one with changed case does not', async () => {
  const evm = list.entries.find((e) => /^0x/.test(e.address));
  assert.equal((await screenInput(evm.address.toUpperCase().replace('0X', '0x'), check)).outcome, 'BLOCK');
  assert.equal((await screenInput(evm.address.toLowerCase(), check)).outcome, 'BLOCK');
  const tron = list.entries.find((e) => /^T/.test(e.address) && e.chain === 'TRX');
  assert.equal((await screenInput(tron.address, check)).outcome, 'BLOCK');
  assert.equal((await screenInput(tron.address.toLowerCase(), check)).ok, false, 'lower-cased Tron fails its checksum, so it is refused rather than matched');
});

test('an address on another chain blocks only when it is on the list exactly as pasted', async () => {
  const ltc = list.entries.find((e) => e.chain === 'LTC');
  const hit = await screenInput(ltc.address, check);
  assert.deepEqual([hit.ok, hit.outcome], [true, 'BLOCK']);
  assert.equal((await screenInput(ltc.address.toLowerCase(), check)).ok, false);
});

test('list provenance carries the publish date, the digest and the raw SDN sha256', () => {
  assert.equal(check.meta.publish_date, '10/21/2026');
  assert.match(check.meta.list_digest, /^[0-9a-f]{64}$/);
  assert.match(check.meta.raw_sha256, /^[0-9a-f]{64}$/);
  assert.ok(list.entries.every((e) => Array.isArray(e.programs) && e.programs.length > 0), 'every entry has its OFAC program');
});

test('receipt round trip: two checks chain, and the site verifier passes the file', async () => {
  const first = await recordCheck((await loadChain(null, check.meta)).chain, check.meta, await screenInput(list.entries[0].address, check), FIXED);
  const second = await recordCheck(first.chain, check.meta, await screenInput(CLEAN_EXAMPLE, check), FIXED);
  const chain = second.chain;
  assert.equal(chain.receipts.length, 2);
  assert.equal(chain.receipts[1].prev_hash, chain.receipts[0].this_hash);
  assert.equal(chain.receipts[0].verdict.decision, 'DENY');
  assert.equal(chain.receipts[1].verdict.decision, 'ALLOW');
  const outcome = await verifyText(packageText(chain));
  assert.equal(outcome.kind, 'pass');
  assert.equal((await verifyReceiptAt(chain, 0)).kind, 'pass', 'a prefix of the chain verifies on its own');
  assert.equal((await verifyReceiptAt(chain, 1)).receipts.length, 2);
});

test('tamper: flipping the verdict, the address or a link makes the verifier fail', async () => {
  const { chain } = await recordCheck((await loadChain(null, check.meta)).chain, check.meta, await screenInput(CLEAN_EXAMPLE, check), FIXED);
  const twice = (await recordCheck(chain, check.meta, await screenInput(list.entries[0].address, check), FIXED)).chain;
  const edits = {
    outcome: (c) => { c.receipts[0].action.params.outcome = 'BLOCK'; },
    address: (c) => { c.receipts[1].action.params.beneficiary_address = CLEAN_EXAMPLE; },
    decision: (c) => { c.receipts[1].verdict.decision = 'ALLOW'; },
    link: (c) => { c.receipts[1].prev_hash = 'a'.repeat(64); },
    signature: (c) => { const s = c.receipts[0].verdict.signature; c.receipts[0].verdict.signature = (s[0] === 'a' ? 'b' : 'a') + s.slice(1); },
  };
  for (const [name, edit] of Object.entries(edits)) {
    const copy = structuredClone(twice);
    edit(copy);
    assert.equal((await verifyText(packageText(copy))).kind, 'fail', name);
  }
  // Dropping the first receipt breaks the genesis link of what is left.
  const dropped = { ...twice, receipts: twice.receipts.slice(1) };
  assert.equal((await verifyText(packageText(dropped))).kind, 'fail');
});

test('storage: the chain is saved, restored and verified; edited, foreign or older-list data starts a new chain', async () => {
  const storage = memoryStorage();
  const { chain } = await recordCheck((await loadChain(storage, check.meta)).chain, check.meta, await screenInput(CLEAN_EXAMPLE, check), FIXED);
  assert.equal(saveChain(storage, chain), true);
  const back = await loadChain(storage, check.meta);
  assert.deepEqual([back.restarted, back.chain.receipts.length], [false, 1]);

  const edited = structuredClone(chain);
  edited.receipts[0].action.params.outcome = 'BLOCK';
  const r1 = await loadChain(memoryStorage({ [STORAGE_KEY]: JSON.stringify(edited) }), check.meta);
  assert.deepEqual([r1.restarted, r1.chain.receipts.length], [true, 0]);
  const r2 = await loadChain(memoryStorage({ [STORAGE_KEY]: '{not json' }), check.meta);
  assert.deepEqual([r2.restarted, r2.chain.receipts.length], [true, 0]);
  const r3 = await loadChain(memoryStorage({ [STORAGE_KEY]: JSON.stringify({ ...chain, list_snapshot: 'f'.repeat(64) }) }), check.meta);
  assert.equal(r3.restarted, true);
  clearChain(storage);
  assert.equal(storage.map.size, 0);
  assert.equal(saveChain(null, chain), false, 'no storage is a normal case');
  const full = { getItem: () => null, setItem: () => { throw new DOMException('full', 'QuotaExceededError'); } };
  assert.equal(saveChain(full, chain), false, 'a full store does not throw');
});

test('a full chain rolls over to a new one that still verifies', async () => {
  let chain = (await loadChain(null, check.meta)).chain;
  const clean = await screenInput(CLEAN_EXAMPLE, check);
  chain = { ...chain, receipts: Array.from({ length: MAX_CHAIN_RECEIPTS }, () => null) };
  const rolled = await recordCheck(chain, check.meta, clean, FIXED);
  assert.equal(rolled.rolledOver, true);
  assert.equal(rolled.chain.receipts.length, 1);
  assert.equal((await verifyText(packageText(rolled.chain))).kind, 'pass');
});
