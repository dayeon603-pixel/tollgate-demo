// Indirect exposure re-derived in the page from the recorded RPC responses (js/exposure-core.js), good and tampered.
// The recorded run is results/exposure/run1_complete in the exposure research repository, copied to data/exposure/.
// Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  EvidenceError, TRANSFER_TOPIC, digestOf, formatAmount, normaliseRequest, parseLogs, rederive, tamperAmount, verifyExposure,
} from '../js/exposure-core.js';
import { sha256Hex } from '../js/workbench.js';

const dataText = (name) => readFile(new URL(`../data/exposure/${name}`, import.meta.url), 'utf8');
const evidenceText = await dataText('evidence.json');
const evidence = JSON.parse(evidenceText);
const output = JSON.parse(await dataText('output.json'));
const replay = JSON.parse(await dataText('replay.json'));
const params = output.receipt.action.params;

const LISTED = '0x7ff9cfad3877f21d41da833e2f775db0569ee3d9';
const MIDDLE = '0x71191c6199d5d5178822c5cc19fab83634929a5b';
const TARGET = '0xa6bd06b4471982f5bc0f6f9ebd24cfacdd68e43b';
const TX1 = '0xf61a404f84dfa192b13bce84b765c52abeb4146d0d519892475037fbb418b365';
const TX2 = '0x01d9aaf6f5b4481baf3290c6b4acc57fc2ca4e3bd2ca5f96428210e6d8f3366f';
const byId = (outcome) => Object.fromEntries(outcome.checks.map((c) => [c.id, c.ok]));

test('the copied files keep the sha256 of the research repo files (SHA256SUMS), and the evidence file matches replay.json', async () => {
  const sums = new Map((await dataText('SHA256SUMS')).trim().split('\n').map((l) => l.split('  ').reverse()));
  assert.equal(sums.size, 5);
  for (const [name, want] of sums) assert.equal(await sha256Hex(await dataText(name)), want, name);
  assert.equal(await sha256Hex(evidenceText), replay.evidence_file_sha256);
});

test('the evidence digest the receipt signs is reproduced with the browser hash and the canonical JSON of the verifier', async () => {
  assert.equal(await digestOf(evidence), params.evidence_sha256);
  assert.equal(params.evidence_sha256, output.evidence_sha256);
  for (const r of evidence.responses) assert.equal(await sha256Hex(r.body), r.sha256);
});

test('the Transfer topic is the Keccak-256 of the event signature', () => {
  assert.equal(TRANSFER_TOPIC, '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef');
});

test('good evidence re-derives the recorded 2-hop path and passes all five checks', async () => {
  const outcome = await verifyExposure({ evidence, output });
  assert.deepEqual(byId(outcome), { evidence_digest: true, request: true, lists: true, logs: true, result: true });
  assert.equal(outcome.ok, true);
  const { derived } = outcome;
  assert.equal(derived.status, 'exposed');
  assert.equal(derived.shortest_hops, 2);
  assert.equal(derived.truncated, false);
  const [path] = derived.paths;
  assert.deepEqual(path.nodes, [LISTED, MIDDLE, TARGET]);
  assert.deepEqual(path.listed_on, [{ list_id: 'ofac_sdn', entry_id: 'OFAC-ETH-0x7ff9cfad', entry_name: 'GARANTEX EUROPE OU' }]);
  assert.deepEqual(path.transfers.map((t) => [t.hop, t.tx_hash, t.block, t.log_index, t.amount, t.from, t.to]), [
    [1, TX1, 14526605, 177, '358003.000000', LISTED, MIDDLE],
    [2, TX2, 14526866, 31, '10490.000000', MIDDLE, TARGET],
  ]);
  assert.equal(path.amount_reaching_target, '10490.000000', 'the smaller of the two transfers');
  assert.deepEqual(derived.stats, output.stats);
  assert.equal(outcome.bodies.length, 3);
});

test('tampered amount: the response hash, the evidence digest and the re-derived result all fail', async () => {
  const edit = tamperAmount(evidence, TX1, 1_000_000n);
  assert.equal(edit.from, 358003000000n);
  assert.equal(edit.to, 358004000000n);
  const outcome = await verifyExposure({ evidence: edit.evidence, output });
  assert.equal(outcome.ok, false);
  assert.deepEqual(byId(outcome), { evidence_digest: false, request: true, lists: true, logs: false, result: false });
  assert.match(outcome.checks.find((c) => c.id === 'logs').detail, /does not match its sha256/);
  assert.equal(outcome.derived.paths.length, 0, 'the edited node is not expanded, so no path is found');
  assert.equal(outcome.derived.status, 'inconclusive');
  assert.equal(evidence.responses.find((r) => r.body.includes(TX1.slice(2))).body.includes('358003'), false, 'the input copy is untouched (the amount is hex there)');
  assert.equal(await digestOf(evidence), params.evidence_sha256, 'the original still hashes to the receipt');
});

test('an edited log whose hash was recomputed still fails the digest the receipt signs', async () => {
  const edit = tamperAmount(evidence, TX1, 1_000_000n);
  const victim = edit.evidence.responses.find((r) => r.body.includes(edit.to.toString(16)));
  victim.sha256 = await sha256Hex(victim.body);
  const outcome = await verifyExposure({ evidence: edit.evidence, output });
  assert.equal(outcome.ok, false);
  assert.equal(byId(outcome).evidence_digest, false);
  assert.equal(byId(outcome).logs, true, 'the body now matches its own hash');
  assert.equal(byId(outcome).result, false, 'the walk now finds 358,004 and 10,490 and the recorded result differs in the amount');
  assert.equal(outcome.derived.paths[0].transfers[0].amount, '358004.000000');
});

test('first recorded response dropped, as in the research repo\'s tamper_check.txt: digest and result fail', async () => {
  const cut = structuredClone(evidence);
  cut.responses.shift();
  const outcome = await verifyExposure({ evidence: cut, output });
  assert.equal(byId(outcome).evidence_digest, false);
  assert.equal(byId(outcome).result, false);
  assert.equal(outcome.derived.stats.nodes_expanded, 2);
});

test('the listed address removed from the list snapshot: lists, digest and result fail', async () => {
  const cut = structuredClone(evidence);
  cut.lists[0].entries = cut.lists[0].entries.filter((e) => e.address !== LISTED);
  const outcome = await verifyExposure({ evidence: cut, output });
  assert.equal(byId(outcome).lists, false);
  assert.equal(byId(outcome).evidence_digest, false);
  assert.equal(byId(outcome).result, false);
  assert.equal(outcome.derived.paths.length, 0);
});

test('a log of another contract, or in the wrong position, is refused rather than read', () => {
  const token = evidence.request.tokens.find((t) => t.symbol === 'USDT');
  const body = evidence.responses.find((r) => r.query.node === MIDDLE).body;
  const q = evidence.responses.find((r) => r.query.node === MIDDLE).query;
  assert.ok(parseLogs(body, token, 'to', MIDDLE, q.from_block, q.to_block).transfers.length > 0);
  assert.throws(() => parseLogs(body, { ...token, address: evidence.request.tokens[0].address }, 'to', MIDDLE, q.from_block, q.to_block), /another contract/);
  assert.throws(() => parseLogs(body, token, 'from', MIDDLE, q.from_block, q.to_block), /queried position/);
  assert.throws(() => parseLogs(body, token, 'to', MIDDLE, q.from_block, q.from_block), /outside the block range/);
  assert.throws(() => parseLogs('not json', token, 'to', MIDDLE, 0, 1), /not JSON/);
  assert.throws(() => parseLogs('{"result":5}', token, 'to', MIDDLE, 0, 1), /no result list/);
});

test('request and document shape: malformed input is a named error, never a pass', async () => {
  assert.throws(() => normaliseRequest({ ...evidence.request, max_hops: 4 }), EvidenceError);
  assert.throws(() => normaliseRequest({ ...evidence.request, address: '0xABC' }), /lower-case 0x address/);
  assert.throws(() => normaliseRequest({ ...evidence.request, chain: 'BTC' }), /only chain ETH/);
  assert.throws(() => normaliseRequest({ ...evidence.request, tokens: [] }), /non-empty/);
  await assert.rejects(() => rederive({ ...evidence, format: 'other' }), /evidence format/);
  const broken = { ...evidence, request: { ...evidence.request, max_hops: 9 } };
  const outcome = await verifyExposure({ evidence: broken, output });
  assert.equal(outcome.ok, false);
  assert.equal(outcome.derived, null);
});

test('tamperAmount refuses a transaction no response holds, and formatAmount has no float in the path', () => {
  assert.throws(() => tamperAmount(evidence, `0x${'ab'.repeat(32)}`, 1n), /no recorded response/);
  assert.equal(formatAmount(358003000000n, 6), '358003.000000');
  assert.equal(formatAmount(1n, 6), '0.000001');
  assert.equal(formatAmount(12n, 0), '12');
  assert.equal(formatAmount(2n ** 200n, 6).replace('.', ''), (2n ** 200n).toString());
});
