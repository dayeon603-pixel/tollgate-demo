// The full-bundle check (js/layers-ui.js): the vendored verifier core, run on the sample bundle in
// data/layers_sample, must give the Tollgate command line's exit code and report, line for line.
// tests/fixtures/layers_parity.json is the command line's own output (scripts/gen_layers_parity.py).
// Run: node --test tests/layers.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import '../js/vendor/tollgate-noble.js';
import { run } from '../js/vendor/tollgate-verify-core.js';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');
const sample = async (name) => read(`data/layers_sample/${name}`);
const parity = JSON.parse(await read('tests/fixtures/layers_parity.json'));
const pins = JSON.parse(await sample('log_keys.json'));
/** The issuer's key, as an examiner would hold it from another channel. */
const signer = JSON.parse(await sample('bundle.json')).receipts[0].verdict.authorizer_id;

async function inputs(overrides = {}) {
  return {
    bundle: await sample('bundle.json'),
    rulebook: await sample('rulebook.json'),
    pqSignatures: await sample('pq_signatures.json'),
    pqKeys: await sample('pq_keys.json'),
    transparency: await sample('transparency.json'),
    witnesses: await sample('witness_policy.json'),
    priorHead: await sample('prior_head.json'),
    approvers: await sample('approvers.json'),
    vault: [await sample('vault.json')],
    logKey: pins.log_key,
    logPqKey: pins.log_pq_key,
    signers: [signer],
    requireHybrid: true,
    requireSealedPii: true,
    ...overrides,
  };
}

const NOTHING = { rulebook: null, pqSignatures: null, pqKeys: null, transparency: null, witnesses: null, priorHead: null, approvers: null, vault: [], logKey: null, logPqKey: null, signers: null, requireHybrid: false, requireSealedPii: false };

function same(name, result) {
  assert.equal(result.exit, parity[name].exit, `${name}: exit code`);
  assert.deepEqual(result.lines, parity[name].lines, `${name}: report`);
}

test('sample bundle: every pin and flag gives the command line\'s PASS, exit 0', async () => {
  const result = run(await inputs());
  assert.equal(result.exit, 0);
  assert.equal(result.overall, 'PASS');
  same('every pin and flag', result);
});

test('sample bundle: the files without their pins say "PASS with N unchecked", exit 3, as the command line does', async () => {
  const result = run(await inputs({ rulebook: null, pqKeys: null, witnesses: null, priorHead: null, logKey: null, logPqKey: null, signers: null, requireHybrid: false, requireSealedPii: false }));
  assert.equal(result.exit, 3);
  assert.match(result.overall, /^PASS with \d+ unchecked$/);
  same('files without pins', result);
});

test('sample bundle: alone, and with its rulebook, fail where the command line fails (a hybrid receipt with no signature file)', async () => {
  const bundle = await sample('bundle.json');
  same('bundle alone', run({ ...NOTHING, bundle }));
  same('bundle and rulebook', run({ ...NOTHING, bundle, rulebook: await sample('rulebook.json') }));
});

test('sample bundle: one amount changed is a FAIL, exit 1, same report', async () => {
  const doc = JSON.parse(await sample('bundle.json'));
  doc.receipts[1].action.params.amount_usd += 1;
  same('one amount changed', run(await inputs({ bundle: JSON.stringify(doc, null, 2) })));
});

// A wrong pin and a malformed pin are different answers, and this used to test only the second one.
// The key here was '00'.repeat(32) until 2026-12-26: all zeros is a small-order Ed25519 point, so the
// verifier now refuses it as a malformed option (exit 2) before any head is checked, and the test that
// looked like "a wrong key fails" would have passed even if every genuine wrong key were accepted.
// WRONG_LOG_KEY is a real Ed25519 public key (the one for private seed 0x11 * 32) that did not sign
// this head, so pinning it exercises the check the name claims.
const WRONG_LOG_KEY = 'd04ab232742bb4ab3a1368bd4615e4e6d0224ab71a016baf8520a332c9778737';

test('sample bundle: a wrong pinned log key and a missing witness policy do not read as a pass', async () => {
  const wrongKey = run(await inputs({ logKey: WRONG_LOG_KEY }));
  assert.equal(wrongKey.exit, 1, 'a head signed by another key is a FAIL, not an input error');
  assert.match(wrongKey.lines.join('\n'), /transparency head: the head is signed by a different key/);
  const noWitnesses = run(await inputs({ witnesses: null }));
  assert.equal(noWitnesses.exit, 3);
});

test('sample bundle: a small-order log key is a malformed option, not a verdict', async () => {
  const smallOrder = run(await inputs({ logKey: '00'.repeat(32) }));
  assert.equal(smallOrder.exit, 2, 'a key no one can hold is an input error, before any check runs');
});

test('an unreadable bundle is exit 2, not a verdict', () => {
  assert.equal(run({ ...NOTHING, bundle: '{not json' }).exit, 2);
  assert.equal(run({ ...NOTHING, bundle: '{"list_snapshot":"x"}' }).exit, 2);
});

test('SHA256SUMS lists every sample file with its hash', async () => {
  const sums = new Map((await read('data/layers_sample/SHA256SUMS')).trim().split('\n').map((l) => l.split(/\s+/).reverse()));
  const files = (await readdir(new URL('../data/layers_sample', import.meta.url))).filter((f) => f !== 'SHA256SUMS').sort();
  assert.deepEqual([...sums.keys()].sort(), files);
  for (const name of files) assert.equal(createHash('sha256').update(await sample(name)).digest('hex'), sums.get(name), name);
});

test('the sample holds public keys and signatures only: no private key material', async () => {
  for (const name of (await readdir(new URL('../data/layers_sample', import.meta.url))).filter((f) => f.endsWith('.json'))) {
    assert.doesNotMatch(await sample(name), /private|secret|seed|BEGIN [A-Z ]*KEY|"d"\s*:/i, name);
  }
});

// This can only check the files against the note beside them: the Tollgate sources are not here, so
// it cannot know they are what that repository exports. Its test_export_to_demo.py checks that half.
// The name said otherwise until 2026-12-26, which is part of how a core five commits behind went
// unnoticed: the reassuring half was being read as both.
test('the vendored files make no network call and match the hashes recorded beside them', async () => {
  const forbidden = [/\bfetch\s*\(/, /XMLHttpRequest/, /WebSocket/, /EventSource/, /sendBeacon/, /\bimport\s*\(/, /\bnew\s+Worker/, /https?:\/\//];
  for (const name of ['tollgate-noble.js', 'tollgate-verify-core.js']) {
    const text = await read(`js/vendor/${name}`);
    for (const pattern of forbidden) assert.doesNotMatch(text, pattern, `${name} matches ${pattern}`);
  }
  const readme = await read('js/vendor/README.md');
  for (const name of ['tollgate-noble.js', 'tollgate-verify-core.js']) {
    const digest = createHash('sha256').update(await read(`js/vendor/${name}`)).digest('hex');
    assert.ok(readme.includes(digest), `${name} sha256 ${digest} is not recorded in js/vendor/README.md`);
  }
});

test('labels: the card says what is sample and what is the visitor\'s, and the page states no verdict of its own', async () => {
  const ui = await read('js/layers-ui.js');
  assert.match(ui, /Sample data\. The payments, names and keys are made up/);
  assert.match(ui, /Your files\. They are read in this browser and not uploaded/);
  assert.doesNotMatch(ui, /\.innerHTML|insertAdjacentHTML/);
  const html = await read('app.html');
  assert.match(html, /id="ly-card"/);
});

// One request id is one receipt. The bundles are minted by the Tollgate repository's test kit; the command
// line's own output is recorded in tests/fixtures/request_id_parity.json (scripts/gen_request_id_parity.py).
const requestIds = JSON.parse(await read('tests/fixtures/request_id_parity.json'));
// Keys that describe the fixture rather than name a case. A fixture is only evidence of what the
// command line said if it records which command line, so `source` is required, not merely skipped.
const NOT_A_CASE = ['label', 'source'];
const cases = (fixture) => Object.entries(fixture).filter(([k]) => !NOT_A_CASE.includes(k));
for (const [name, want] of cases(requestIds)) {
  test(`request ids: ${name} gives the command line's exit code and report`, () => {
    const result = run({ ...NOTHING, bundle: want.bundle });
    assert.equal(result.exit, want.exit, `${name}: exit code`);
    assert.deepEqual(result.lines, want.lines, `${name}: report`);
  });
}

test('request ids: a repeated id fails the later receipt and names the first', () => {
  const want = requestIds['one request id on two receipts'];
  assert.equal(want.exit, 1);
  assert.ok(want.lines.some((l) => l.includes('request id: the request id was already used by the receipt at seq 0')));
});

// Witness key rotation and revocation. SAMPLE data: throwaway keys, minted by the Tollgate repository's own
// tooling (scripts/gen_witness_rotation_parity.py), the command line's output recorded beside each policy.
const rotation = JSON.parse(await read('tests/fixtures/witness_rotation_parity.json'));
assert.match(rotation.label, /^Sample data\./);
test('every parity fixture records the Tollgate commit it was generated from', () => {
  // A fixture is evidence of what the command line said only if it says which command line. Three of
  // these generators took a checkout path that looked like a pin and was not, so until 2026-12-26 a
  // fixture could carry one build's authority and another's output with nothing on the file saying so.
  for (const [file, fixture] of [['layers_parity.json', parity], ['request_id_parity.json', requestIds], ['witness_rotation_parity.json', rotation]]) {
    assert.match(fixture.source?.tollgate_commit ?? '', /^[0-9a-f]{7,40}$/, `${file} does not record the commit it was generated from`);
  }
});

for (const [name, want] of cases(rotation)) {
  test(`witness rotation (sample): ${name} gives the command line's exit code and report`, () => {
    const result = run({ ...NOTHING, bundle: want.bundle, transparency: want.transparency, witnesses: want.witnesses, logKey: want.logKey });
    assert.equal(result.exit, want.exit, `${name}: exit code`);
    assert.deepEqual(result.lines, want.lines, `${name}: report`);
  });
}

test('witness rotation (sample): the fixture holds public keys and signatures only', () => {
  assert.doesNotMatch(JSON.stringify(rotation), /private|secret|seed|BEGIN [A-Z ]*KEY|"d"\s*:/i);
});
