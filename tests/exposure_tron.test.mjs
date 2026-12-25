// The Tron trace on features.html: a REAL recording (data/exposure_tron, copied by scripts/gen_exposure_tron.py from the
// Tollgate repository), re-derived with the verifier core the Tollgate repository exports (js/vendor), the same code as
// `tollgate-verify --exposure`. tests/fixtures/exposure_tron_parity.json is the command line's own output for the same
// files, so the page's core must give its exit code and report line for line, good and tampered.
// Run: node --test tests/exposure_tron.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import '../js/vendor/tollgate-noble.js';
import { checkReceiptParams, rederive, run } from '../js/vendor/tollgate-verify-core.js';
import { tamperAmount } from '../js/exposure-core.js';
import { sha256Hex } from '../js/workbench.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const data = (name) => read(`data/exposure_tron/${name}`);
const parity = JSON.parse(await read('tests/fixtures/exposure_tron_parity.json'));
const signer = JSON.parse(await read('data/exposure_tron/bundle.json')).receipts[0].verdict.authorizer_id;
const evidenceText = await data('evidence.json');
const bundleText = await data('bundle.json');
const evidence = JSON.parse(evidenceText);
const params = JSON.parse(bundleText).receipts[0].action.params;

const LISTED = 'TBKpozurdWLrbKkxtDqkveeq1dSB8Axj3V';
const MIDDLE = 'TDRgd2DaDJXvdmtZ7A64nr7FHRzj27gW6m';
const TARGET = 'TQt8LFxeZLSDSxTPkbugLu1X5uzVAkra8V';

test('the copied files keep the sha256 recorded in SHA256SUMS', async () => {
  const sums = new Map((await data('SHA256SUMS')).trim().split('\n').map((l) => l.split('  ').reverse()));
  assert.deepEqual([...sums.keys()].sort(), ['PROVENANCE.md', 'bundle.json', 'evidence.json', 'verify.txt']);
  for (const [name, want] of sums) assert.equal(await sha256Hex(await data(name)), want, name);
});

test('the evidence is labelled REAL and the trace says it was cut', async () => {
  assert.match(evidence.meta.label, /^REAL:/);
  assert.equal(evidence.meta.endpoint, 'https://api.trongrid.io/jsonrpc');
  assert.match(await data('PROVENANCE.md'), /REAL data/);
  const [cut] = params.result.truncation.find((t) => t.reason === 'fanout_cap').nodes;
  // The numbers features.html states in words ("2 of the 13 senders to the middle address were not followed").
  assert.deepEqual([cut.node, cut.peers, cut.unlisted_dropped], [MIDDLE, 13, 2]);
  const page = await read('features.html');
  assert.ok(page.includes('2 of the 13 senders to the middle address were not followed'));
  assert.ok(page.includes('73,340,000 to 73,344,998'));
  assert.equal(params.request.from_block, 73340000);
  assert.equal(params.request.to_block, 73344998);
});

test('the page core passes the good evidence with the command line exit code and report', async () => {
  const out = run({ bundle: bundleText, exposure: [evidenceText], signers: [signer] });
  assert.match(parity.source?.tollgate_commit ?? '', /^[0-9a-f]{7,40}$/, 'exposure_tron_parity.json does not record the commit it was generated from');
  assert.equal(out.exit, parity['good evidence'].exit);
  assert.deepEqual(out.lines, parity['good evidence'].lines);
  assert.equal(out.exit, 0);
  assert.equal((await data('verify.txt')).trimEnd().split('\n').join('\n'), parity['good evidence'].lines.join('\n'));
});

test('without the evidence it is not a pass, as on the command line', () => {
  const out = run({ bundle: bundleText, signers: [signer] });
  assert.equal(out.exit, parity['no evidence'].exit);
  assert.deepEqual(out.lines, parity['no evidence'].lines);
  assert.equal(out.exit, 3);
});

test('the Tamper button edit fails the same three checks as the command line and no path re-derives', () => {
  const tx = parity.tx_hash_edited;
  const edited = tamperAmount(evidence, tx, 1_000_000n).evidence;
  const out = run({ bundle: bundleText, exposure: [JSON.stringify(edited)], signers: [signer] });
  assert.equal(out.exit, parity['one amount edited'].exit);
  assert.deepEqual(out.lines, parity['one amount edited'].lines);
  const checks = checkReceiptParams(params, edited);
  assert.deepEqual(checks.map((c) => [c.name, c.ok]), [['evidence_digest', false], ['request', true], ['lists', true], ['logs', false], ['result', false]]);
  assert.equal(rederive(edited)[0].paths.length, 0);
});

test('the re-derived path is the recorded one: listed address, middle address, target, 7273 USDT reaching it', () => {
  const [derived, problems] = rederive(evidence);
  assert.deepEqual(problems, []);
  assert.equal(derived.status, 'exposed');
  assert.equal(derived.truncated, true);
  const [path] = derived.paths;
  assert.deepEqual(path.nodes, [LISTED, MIDDLE, TARGET]);
  assert.deepEqual(path.listed_on, [{ list_id: 'ofac_sdn', entry_id: 'OFAC-TRX-tbkpozurdw', entry_name: 'XINBI GUARANTEE' }]);
  assert.equal(path.amount_reaching_target, '7273.000000');
  assert.deepEqual(path.transfers.map((t) => [t.from, t.to, t.amount, t.block]), [
    [LISTED, MIDDLE, '7273.000000', 73343843],
    [MIDDLE, TARGET, '10000.000000', 73344675],
  ]);
});
