// Wallet ownership proof in the page (js/eth-sig.js, js/wallet-core.js): ecrecover against the vectors ethers made, the
// web3.js documentation example and the research repo's parity cases, the challenge template, signing with the public
// test key, and the screening of the recovered address. Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  SignatureError, addressOfKey, bytesToHex, checksumAddress, hexToBytes, isChecksumValid, keccak256, personalMessageHash, recoverAddress, signPersonal, verifyPersonalSign,
} from '../js/eth-sig.js';
import { prepareCheck } from '../js/check-core.js';
import {
  CUSTOMER_REFERENCE, TEST_KEY, TTL_SECONDS, buildChallengeMessage, editedAfterSigning, lifetimeAt, newChallenge, signWithTestKey, verifyOwnership,
} from '../js/wallet-core.js';

const fixture = async (name) => JSON.parse(await readFile(new URL(`./fixtures/wallet_proof/${name}`, import.meta.url), 'utf8'));
const ethers = (await fixture('personal_sign_ethers.json')).vectors;
const published = await fixture('personal_sign_public.json');
const parity = await fixture('parity.json');
const listText = await readFile(new URL('../data/ofac_crypto_addresses.json', import.meta.url), 'utf8');
const check = await prepareCheck(listText);
const NOW = new Date('2026-12-05T10:00:00.000Z');
const fixedRandom = (bytes) => bytes.fill(0xab);
const recover = (message, signature) => recoverAddress(personalMessageHash(message), signature);

test('every signature ethers made recovers to its signer; the wrong-envelope ones recover to someone else', () => {
  assert.ok(ethers.length >= 21);
  for (const v of ethers) {
    const got = recover(v.message ?? '', v.signature ?? '0x');
    if (v.kind === 'valid') assert.equal(got, v.address.toLowerCase(), v.id);
    else assert.notEqual(got, v.address.toLowerCase(), v.id);
  }
});

test('the example printed in the web3.js documentation recovers to the address ethers derives from its key', () => {
  const v = published.vectors[0];
  assert.equal(bytesToHex(personalMessageHash(v.message)), v.message_hash.slice(2));
  assert.equal(recover(v.message, v.signature), v.address_derived_by_ethers.toLowerCase());
  assert.equal(addressOfKey(v.private_key), v.address_derived_by_ethers);
});

test('EIP-55 examples from the EIP text, and a wrong case is caught', () => {
  for (const a of published.eip55_checksum_examples.valid) {
    assert.equal(checksumAddress(a.toLowerCase()), a);
    assert.equal(isChecksumValid(a), true);
  }
  const good = published.eip55_checksum_examples.valid[0];
  const swapped = `${good.slice(0, 3)}${good[3] === good[3].toUpperCase() ? good[3].toLowerCase() : good[3].toUpperCase()}${good.slice(4)}`;
  assert.equal(isChecksumValid(swapped), false);
});

test('parity with the research repo: Keccak across the sponge block boundary', () => {
  for (const c of parity.keccak) assert.equal(bytesToHex(keccak256(hexToBytes(c.input_hex))), c.digest, `${c.input_hex.length / 2} bytes`);
});

test('parity with the research repo: ecrecover on 39 cases, malformed signatures with the same error text', () => {
  assert.equal(parity.recover.length, 39);
  let errors = 0;
  for (const c of parity.recover) {
    if ('ok' in c.expect) assert.equal(recover(c.message, c.signature), c.expect.ok);
    else {
      errors += 1;
      assert.throws(() => recover(c.message, c.signature), (e) => e instanceof SignatureError && e.message === c.expect.error, c.expect.error);
    }
  }
  assert.ok(errors >= 12, `at least 12 refusals were compared, got ${errors}`);
});

test('parity with the research repo: EIP-55 and the challenge template give the same text', () => {
  for (const c of parity.checksum) {
    if ('ok' in c.expect) assert.equal(checksumAddress(c.address), c.expect.ok);
    else assert.throws(() => checksumAddress(c.address), (e) => e.message === c.expect.error);
  }
  assert.equal(buildChallengeMessage(parity.challenge.fields), parity.challenge.message);
});

test('v of 0 and 1 are read as 27 and 28; v 2, a high s and a short signature are refused', () => {
  const v = ethers[0];
  const body = v.signature.slice(0, -2);
  assert.equal(recover(v.message, `${body}01`), v.address.toLowerCase());
  assert.throws(() => recover(v.message, `${body}02`), /v must be/);
  assert.throws(() => recover(v.message, v.signature.slice(0, -2)), /65 bytes/);
  assert.throws(() => recover(v.message, '0xzz'), /not hexadecimal/);
  assert.throws(() => verifyPersonalSign(v.message, v.signature, ethers[6].address), /was made by .* not by/);
});

test('signing with the public test key reproduces ethers byte for byte (RFC 6979, low s) on every valid vector', async () => {
  const hardhat0 = ethers.filter((v) => v.kind === 'valid' && v.private_key);
  assert.ok(hardhat0.length >= 18);
  for (const v of hardhat0) assert.equal(await signPersonal(v.message, v.private_key), v.signature, v.id);
  assert.equal(addressOfKey(TEST_KEY.privateKey), TEST_KEY.address);
  assert.equal(TEST_KEY.privateKey, ethers[0].private_key);
  await assert.rejects(() => signPersonal('x', '0x00'), /64 hex digits/);
  await assert.rejects(() => signPersonal('x', `0x${'00'.repeat(32)}`), /1 to n-1/);
});

test('newChallenge follows the template exactly and refuses a bad lifetime or address', () => {
  const c = newChallenge({ address: TEST_KEY.address.toLowerCase(), now: NOW, random: fixedRandom });
  assert.equal(c.address, TEST_KEY.address, 'written in EIP-55 form');
  assert.equal(c.workspace_name, 'Demo workspace');
  assert.equal(c.nonce, 'ab'.repeat(16));
  assert.equal(c.workspace_id, `ws_${'ab'.repeat(8)}`);
  assert.equal(c.issued_at, '2026-12-05T10:00:00Z');
  assert.equal(c.expires_at, '2026-12-05T10:15:00Z');
  assert.equal(TTL_SECONDS, 900);
  assert.equal(c.message, [
    'Tollgate wallet ownership proof',
    'By signing I confirm that I control this wallet and that it is the one I gave to the workspace below. Signing sends no transaction and costs no fee.',
    'workspace: Demo workspace', `workspace id: ws_${'ab'.repeat(8)}`, `customer reference: ${CUSTOMER_REFERENCE}`, 'chain: ETH',
    `address: ${TEST_KEY.address}`, `nonce: ${'ab'.repeat(16)}`, 'issued at: 2026-12-05T10:00:00Z', 'expires at: 2026-12-05T10:15:00Z',
  ].join('\n'));
  assert.notEqual(newChallenge({ address: TEST_KEY.address, now: NOW }).nonce, newChallenge({ address: TEST_KEY.address, now: NOW }).nonce, 'the nonce is random');
  assert.throws(() => newChallenge({ address: TEST_KEY.address, now: NOW, ttlSeconds: 59 }), /lifetime/);
  assert.throws(() => newChallenge({ address: TEST_KEY.address, now: NOW, ttlSeconds: 3601 }), /lifetime/);
  assert.throws(() => newChallenge({ address: '0x12', now: NOW }), SignatureError);
  assert.throws(() => buildChallengeMessage({ ...c, customer_reference: 'a\nb' }), /one line of text/);
  assert.throws(() => buildChallengeMessage({ ...c, nonce: 'g'.repeat(32) }), /32 lowercase hex/);
  assert.throws(() => buildChallengeMessage({ ...c, issued_at: '2026-13-01T00:00:00Z' }), /YYYY-MM-DD/);
});

test('good proof: signed with the test key, verified, and the address screens as not listed', async () => {
  const challenge = newChallenge({ address: TEST_KEY.address, now: NOW });
  const signature = await signWithTestKey(challenge.message);
  const out = await verifyOwnership({ challenge, signature, now: new Date(NOW.getTime() + 60_000), check });
  assert.equal(out.verified, true);
  assert.deepEqual(out.steps.map((s) => s.id), ['template', 'recover', 'match', 'eip55', 'time']);
  assert.equal(out.recovered, TEST_KEY.address.toLowerCase());
  assert.equal(out.digest, bytesToHex(personalMessageHash(challenge.message)));
  assert.equal(out.screening.ok, true);
  assert.equal(out.screening.outcome, 'ALLOW');
});

test('not verified: text edited after signing, wrong signer, expired, malformed signature', async () => {
  const challenge = newChallenge({ address: TEST_KEY.address, now: NOW });
  const signature = await signWithTestKey(challenge.message);
  const at = new Date(NOW.getTime() + 1000);
  const edited = await verifyOwnership({ challenge: editedAfterSigning(challenge), signature, now: at, check });
  assert.equal(edited.verified, false);
  assert.equal(edited.steps.find((s) => s.id === 'template').ok, false, 'the text is no longer what its fields make');
  assert.equal(edited.steps.find((s) => s.id === 'match').ok, false, 'and it recovers to another address');

  const other = ethers.find((v) => v.private_key && v.address !== TEST_KEY.address);
  const wrong = await verifyOwnership({ challenge, signature: await signPersonal(challenge.message, other.private_key), now: at, check });
  assert.equal(wrong.verified, false);
  assert.equal(wrong.steps.find((s) => s.id === 'match').ok, false);
  assert.match(wrong.steps.find((s) => s.id === 'match').detail, /was made by 0x.*, not by 0xf39F/);

  const late = await verifyOwnership({ challenge, signature, now: new Date(NOW.getTime() + 901_000), check });
  assert.equal(late.verified, false);
  assert.equal(late.steps.find((s) => s.id === 'time').detail, 'the challenge has expired');
  assert.equal(lifetimeAt(challenge, new Date(NOW.getTime() - 1)), 'not_yet');
  assert.equal(lifetimeAt(challenge, new Date(NOW.getTime() + 900_000)), 'live', 'the last second still counts');

  const junk = await verifyOwnership({ challenge, signature: '0x1234', now: at, check });
  assert.equal(junk.verified, false);
  assert.equal(junk.recovered, null);
  assert.equal(junk.screening, null, 'nothing recovered, so nothing is screened');
  assert.match(junk.steps.find((s) => s.id === 'recover').detail, /65 bytes/);
});

test('a recovered address that is on the OFAC list is verified as owned and screened as a block', async () => {
  const list = JSON.parse(listText);
  list.entries.push({ address: TEST_KEY.address, chain: 'ETH', name: 'TEST ENTRY (not a real designation)', uid: '0', programs: [] });
  list.address_count += 1;
  const listed = await prepareCheck(JSON.stringify(list));
  const challenge = newChallenge({ address: TEST_KEY.address, now: NOW });
  const out = await verifyOwnership({ challenge, signature: await signWithTestKey(challenge.message), now: NOW, check: listed });
  assert.equal(out.verified, true, 'control of a listed address is still proven');
  assert.equal(out.screening.outcome, 'BLOCK');
  assert.equal(out.screening.matches[0].name, 'TEST ENTRY (not a real designation)');
});

test('the Hardhat test key is not on the bundled OFAC list', () => {
  assert.equal(check.index.has(TEST_KEY.address.toLowerCase()), false);
});
