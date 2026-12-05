/**
 * Self-hosted wallet ownership proof, with no DOM so tests can run it in Node.
 *
 * It builds the challenge text in the exact template of tollgate_verify/wallet_proof.py, checks a
 * signature over it in the page (EIP-191 hash, ecrecover, EIP-55) and screens the recovered address
 * against the bundled OFAC list with the same function the instant check uses. It makes no network
 * request and keeps nothing.
 */
import { SignatureError, checksumAddress, bytesToHex, isChecksumValid, normalizeAddress, personalMessageHash, recoverAddress, signPersonal } from './eth-sig.js';
import { screenInput } from './check-core.js';

export const WORKSPACE_NAME = 'Demo workspace';
export const CUSTOMER_REFERENCE = 'DEMO-0001';
export const CHAIN = 'ETH';
export const TTL_SECONDS = 900;
export const MIN_TTL_SECONDS = 60;
export const MAX_TTL_SECONDS = 3600;
const NONCE_BYTES = 16;
const WORKSPACE_ID_BYTES = 8;
const MS_PER_SECOND = 1000;
const TIME_SHAPE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const NONCE_SHAPE = /^[0-9a-f]{32}$/;
const CHAIN_SHAPE = /^[A-Z0-9]{2,16}$/;
const NO_BREAKS = /[\u0000-\u001f\u007f\u2028\u2029]/;
const FIELDS = ['workspace_id', 'workspace_name', 'customer_reference', 'address', 'chain', 'nonce', 'issued_at', 'expires_at'];

/** Hardhat's first account. The private key is published in Hardhat's documentation: anyone can sign with it. */
export const TEST_KEY = {
  label: 'Hardhat account 0, a public test key',
  privateKey: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  address: '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
};

export const MESSAGE_HEAD =
  'Tollgate wallet ownership proof\n' +
  'By signing I confirm that I control this wallet and that it is the one I gave to the workspace below. ' +
  'Signing sends no transaction and costs no fee.';

/** A time as YYYY-MM-DDTHH:MM:SSZ, which is the only form the template accepts. */
export function formatTime(date) {
  return `${date.toISOString().slice(0, 19)}Z`;
}

/**
 * Raises: Error when the text is not a real YYYY-MM-DDTHH:MM:SSZ time. Returns: milliseconds since the epoch.
 */
export function parseTime(text) {
  if (typeof text !== 'string' || !TIME_SHAPE.test(text)) throw new Error('a time is YYYY-MM-DDTHH:MM:SSZ');
  const date = new Date(text);
  if (Number.isNaN(date.getTime()) || formatTime(date) !== text) throw new Error('a time is YYYY-MM-DDTHH:MM:SSZ');
  return date.getTime();
}

/**
 * The exact text a customer signs. The address is written in its EIP-55 form.
 *
 * Args: fields, the eight values of the template.
 * Raises: Error when a field has a line break or control character (it could add a line of its own to what is
 *   signed), the nonce or a time is not in its form, or the address is not a 0x address.
 */
export function buildChallengeMessage(fields) {
  for (const name of FIELDS) {
    const value = fields[name];
    if (typeof value !== 'string' || !value.trim() || NO_BREAKS.test(value)) throw new Error(`${name} must be one line of text`);
  }
  if (!NONCE_SHAPE.test(fields.nonce)) throw new Error('the nonce is 32 lowercase hex digits');
  if (!CHAIN_SHAPE.test(fields.chain)) throw new Error('the chain is capitals and digits');
  parseTime(fields.issued_at);
  parseTime(fields.expires_at);
  let shown;
  try {
    shown = checksumAddress(fields.address);
  } catch (error) {
    if (error instanceof SignatureError) throw new Error(error.message);
    throw error;
  }
  return (
    `${MESSAGE_HEAD}\n` +
    `workspace: ${fields.workspace_name}\n` +
    `workspace id: ${fields.workspace_id}\n` +
    `customer reference: ${fields.customer_reference}\n` +
    `chain: ${fields.chain}\n` +
    `address: ${shown}\n` +
    `nonce: ${fields.nonce}\n` +
    `issued at: ${fields.issued_at}\n` +
    `expires at: ${fields.expires_at}`
  );
}

function randomHex(byteCount, random) {
  return bytesToHex(random(new Uint8Array(byteCount)));
}

/**
 * A fresh challenge for one address.
 *
 * Args: address, a 0x address; now, a Date; ttlSeconds, 60 to 3600; random, fills a Uint8Array with random
 *   bytes (crypto.getRandomValues in the page, a fixed fill in tests).
 * Returns: { ...fields, message }, with the address in EIP-55 form.
 * Raises: Error when the address or the lifetime is not valid.
 */
export function newChallenge({ address, now, ttlSeconds = TTL_SECONDS, random = (bytes) => crypto.getRandomValues(bytes) }) {
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < MIN_TTL_SECONDS || ttlSeconds > MAX_TTL_SECONDS) throw new Error(`the lifetime is ${MIN_TTL_SECONDS} to ${MAX_TTL_SECONDS} seconds`);
  const fields = {
    workspace_id: `ws_${randomHex(WORKSPACE_ID_BYTES, random)}`,
    workspace_name: WORKSPACE_NAME,
    customer_reference: CUSTOMER_REFERENCE,
    address: checksumAddress(address),
    chain: CHAIN,
    nonce: randomHex(NONCE_BYTES, random),
    issued_at: formatTime(now),
    expires_at: formatTime(new Date(now.getTime() + ttlSeconds * MS_PER_SECOND)),
  };
  return { ...fields, message: buildChallengeMessage(fields) };
}

/**
 * Signs a challenge with the public test key.
 *
 * Returns: the 65-byte signature as 0x hex.
 */
export function signWithTestKey(message) {
  return signPersonal(message, TEST_KEY.privateKey);
}

/** The challenge text as the 0x hex that wallets take for personal_sign (a hex message avoids any text re-encoding). */
export function messageToHex(message) {
  return `0x${bytesToHex(new TextEncoder().encode(message))}`;
}

/** The challenge's lifetime state at a moment: 'not_yet', 'live' or 'expired'. */
export function lifetimeAt(challenge, now) {
  const at = now.getTime();
  if (at < parseTime(challenge.issued_at)) return 'not_yet';
  if (at > parseTime(challenge.expires_at)) return 'expired';
  return 'live';
}

function step(id, ok, detail) {
  return { id, ok, detail };
}

/**
 * Checks a signature over a challenge, in this page, and screens the address that signed.
 *
 * The proof holds when the challenge text is exactly what its fields make, the signature recovers over
 * that text to the stated address, the recovered address has a correct EIP-55 form, and the check falls
 * inside the challenge's life. The sanctions screen of the recovered address is reported next to it and
 * does not decide it: control of a listed address is still a fact worth recording.
 *
 * Args: challenge, from newChallenge (message may have been edited); signature, 0x hex; now, a Date;
 *   check, from prepareCheck.
 * Returns: { verified, steps: [{ id, ok, detail }], digest, recovered, screening }, where screening is
 *   screenInput's answer for the recovered address or null when none was recovered. Never throws for a
 *   bad signature; the reason is in steps.
 */
export async function verifyOwnership({ challenge, signature, now, check }) {
  const steps = [];
  let rebuilt = null;
  try {
    rebuilt = buildChallengeMessage(challenge);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    steps.push(step('template', false, `the challenge fields are not valid: ${error.message}`));
  }
  if (rebuilt !== null) {
    const same = rebuilt === challenge.message;
    steps.push(step('template', same, same ? 'the text is exactly what the template makes from its fields' : 'the text is not what its fields make'));
  }
  const digest = bytesToHex(personalMessageHash(challenge.message));
  let recovered = null;
  try {
    recovered = recoverAddress(personalMessageHash(challenge.message), signature);
    steps.push(step('recover', true, `the signature recovers to ${checksumAddress(recovered)}`));
  } catch (error) {
    if (!(error instanceof SignatureError)) throw error;
    steps.push(step('recover', false, `the signature does not verify: ${error.message}`));
  }
  if (recovered !== null) {
    const stated = normalizeAddress(challenge.address);
    steps.push(step('match', recovered === stated, recovered === stated ? 'the recovered address is the address in the challenge' : `the signature was made by ${checksumAddress(recovered)}, not by ${checksumAddress(stated)}`));
    const shown = checksumAddress(recovered);
    steps.push(step('eip55', isChecksumValid(shown), `EIP-55 form: ${shown}`));
  }
  let life = 'live';
  try {
    life = lifetimeAt(challenge, now);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    life = 'invalid';
  }
  steps.push(step('time', life === 'live', life === 'live' ? 'checked inside the challenge\'s life' : life === 'expired' ? 'the challenge has expired' : life === 'not_yet' ? 'the challenge is not valid yet' : 'a time in the challenge is not valid'));
  const screening = recovered === null ? null : await screenInput(recovered, check);
  const verified = steps.every((s) => s.ok);
  return { verified, steps, digest, recovered, screening };
}

/** Changes one character of the signed text, as someone editing it after signing would. Returns the edited challenge. */
export function editedAfterSigning(challenge) {
  const at = challenge.message.indexOf(challenge.customer_reference) + challenge.customer_reference.length - 1;
  const swapped = challenge.message[at] === '9' ? '8' : '9';
  return { ...challenge, message: `${challenge.message.slice(0, at)}${swapped}${challenge.message.slice(at + 1)}` };
}
