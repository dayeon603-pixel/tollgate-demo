/**
 * Ethereum message signatures in plain BigInt, with no DOM and no network.
 *
 * Verify side: the EIP-191 "personal_sign" hash, secp256k1 public-key recovery (ecrecover) and the
 * EIP-55 checksum. This is a port of tollgate_verify/eth_sig.py (the research repo's verifier) and
 * keeps its error texts, so a bad signature reads the same here as there. The Keccak-256 comes from
 * keccak.js.
 *
 * Sign side: deterministic ECDSA (RFC 6979 with HMAC-SHA-256, low s), used only to sign with the public
 * Hardhat test key on the demo page. On the published vectors it gives the same bytes as ethers.
 * The arithmetic is not constant time. That is acceptable only because the one key it signs with is
 * public. Do not use signPersonal for a secret key.
 */
import { keccak256Hex } from './keccak.js';

const SECP_P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
export const SECP_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const SECP_G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const HALF_N = SECP_N / 2n;
const SIGNATURE_BYTES = 65;
const KEY_BYTES = 32;
const V_TO_RECID = { 0: 0, 1: 1, 27: 0, 28: 1 };
const ADDRESS_SHAPE = /^0[xX][0-9a-fA-F]{40}$/;
const HEX_BODY = /^(?:0[xX])?[0-9a-fA-F]*$/;
const PERSONAL_PREFIX = '\x19Ethereum Signed Message:\n';
const EIP55_UPPER_FROM = 8;

export class SignatureError extends Error {}

const enc = new TextEncoder();
const mod = (a, m) => ((a % m) + m) % m;

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function hexToBytes(hex) {
  const text = hex.replace(/^0[xX]/, '');
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
  return out;
}

const bigToBytes = (n, length = KEY_BYTES) => hexToBytes(n.toString(16).padStart(length * 2, '0'));

/** Keccak-256 of bytes, as bytes. */
export function keccak256(bytes) {
  return hexToBytes(keccak256Hex(bytes));
}

function modInv(a, m) {
  let [r0, r1] = [mod(a, m), m];
  let [s0, s1] = [1n, 0n];
  while (r1 !== 0n) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  return mod(s0, m);
}

function modPow(base, exp, m) {
  let result = 1n;
  let b = mod(base, m);
  let e = exp;
  while (e > 0n) {
    if (e & 1n) result = (result * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return result;
}

function pointAdd(a, b) {
  if (a === null) return b;
  if (b === null) return a;
  const [ax, ay] = a;
  const [bx, by] = b;
  let lambda;
  if (ax === bx) {
    if (mod(ay + by, SECP_P) === 0n) return null;
    lambda = mod(3n * ax * ax * modInv(2n * ay, SECP_P), SECP_P);
  } else {
    lambda = mod((by - ay) * modInv(bx - ax, SECP_P), SECP_P);
  }
  const x = mod(lambda * lambda - ax - bx, SECP_P);
  return [x, mod(lambda * (ax - x) - ay, SECP_P)];
}

function pointMul(k, point) {
  let result = null;
  let addend = point;
  let rest = k;
  while (rest > 0n) {
    if (rest & 1n) result = pointAdd(result, addend);
    addend = pointAdd(addend, addend);
    rest >>= 1n;
  }
  return result;
}

/**
 * Args: address, a 0x address in any letter case.
 * Returns: it in lower case.
 * Raises: SignatureError when it is not 0x and 40 hex digits.
 */
export function normalizeAddress(address) {
  if (typeof address !== 'string' || !ADDRESS_SHAPE.test(address)) throw new SignatureError('an address is 0x and 40 hex digits');
  return `0x${address.slice(2).toLowerCase()}`;
}

/** The EIP-55 mixed-case form of an address. */
export function checksumAddress(address) {
  const body = normalizeAddress(address).slice(2);
  const digest = keccak256Hex(enc.encode(body));
  return `0x${[...body].map((c, i) => (parseInt(digest[i], 16) >= EIP55_UPPER_FROM ? c.toUpperCase() : c)).join('')}`;
}

/** True for an all-lower or all-upper address (no checksum claimed) or one whose mixed case is right. */
export function isChecksumValid(address) {
  normalizeAddress(address);
  const body = address.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return true;
  return checksumAddress(address) === address;
}

/** The EIP-191 version 0x45 hash that wallets sign for "Sign message". Returns 32 bytes. */
export function personalMessageHash(message) {
  const raw = enc.encode(message);
  const head = enc.encode(`${PERSONAL_PREFIX}${raw.length}`);
  const all = new Uint8Array(head.length + raw.length);
  all.set(head);
  all.set(raw, head.length);
  return keccak256(all);
}

function parseSignature(signature) {
  if (typeof signature !== 'string' || !HEX_BODY.test(signature)) throw new SignatureError('the signature is not hexadecimal');
  const text = /^0[xX]/.test(signature) ? signature.slice(2) : signature;
  if (text.length % 2) throw new SignatureError('the signature has an odd number of hex digits');
  const length = text.length / 2;
  if (length !== SIGNATURE_BYTES) throw new SignatureError(`a personal_sign signature is 65 bytes (r, s, v); this one is ${length}`);
  const r = BigInt(`0x${text.slice(0, 64)}`);
  const s = BigInt(`0x${text.slice(64, 128)}`);
  const v = parseInt(text.slice(128, 130), 16);
  const recid = V_TO_RECID[v];
  if (recid === undefined) throw new SignatureError(`v must be 27, 28, 0 or 1; this one is ${v}`);
  if (!(r >= 1n && r < SECP_N)) throw new SignatureError('r is out of range');
  if (!(s >= 1n && s < SECP_N)) throw new SignatureError('s is out of range');
  if (s > HALF_N) throw new SignatureError('s is in the upper half of the curve order (EIP-2 allows only the lower half)');
  return [r, s, recid];
}

function addressOfPoint([x, y]) {
  const xy = new Uint8Array(KEY_BYTES * 2);
  xy.set(bigToBytes(x));
  xy.set(bigToBytes(y), KEY_BYTES);
  return `0x${bytesToHex(keccak256(xy).slice(12))}`;
}

/**
 * ecrecover: the address whose key made a signature over a 32-byte digest.
 *
 * Args: digest, 32 bytes; signature, 65 bytes as hex (r, s, v).
 * Returns: the address in lower case.
 * Raises: SignatureError, with the research verifier's text, for a malformed signature.
 */
export function recoverAddress(digest, signature) {
  const [r, s, recid] = parseSignature(signature);
  if (r >= SECP_P) throw new SignatureError('r is not a coordinate on the curve');
  const ySquared = mod(modPow(r, 3n, SECP_P) + 7n, SECP_P);
  let y = modPow(ySquared, (SECP_P + 1n) / 4n, SECP_P);
  if (mod(y * y, SECP_P) !== ySquared) throw new SignatureError('r is not the x of a curve point, so no key signed this');
  if ((y & 1n) !== BigInt(recid & 1)) y = SECP_P - y;
  const e = mod(BigInt(`0x${bytesToHex(digest)}`), SECP_N);
  const q = pointMul(modInv(r, SECP_N), pointAdd(pointMul(s, [r, y]), pointMul(mod(-e, SECP_N), SECP_G)));
  if (q === null) throw new SignatureError('the signature recovers no key');
  return addressOfPoint(q);
}

/**
 * Args: message, the text that was signed; signature, 65 bytes as hex; address, the address that should have signed.
 * Returns: the recovered address in lower case, when it is the stated one.
 * Raises: SignatureError, naming both addresses when they differ.
 */
export function verifyPersonalSign(message, signature, address) {
  const wanted = normalizeAddress(address);
  const found = recoverAddress(personalMessageHash(message), signature);
  if (found !== wanted) throw new SignatureError(`the signature was made by ${found}, not by ${wanted}`);
  return found;
}

/** Address of a private key (hex, 32 bytes), in EIP-55 form. */
export function addressOfKey(privateKeyHex) {
  const d = BigInt(privateKeyHex);
  if (!(d >= 1n && d < SECP_N)) throw new SignatureError('a private key is 1 to n-1');
  return checksumAddress(addressOfPoint(pointMul(d, SECP_G)));
}

async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, data));
}

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** RFC 6979 section 3.2 nonce for secp256k1 with SHA-256; a fresh candidate each time the generator is asked. */
async function* nonces(d, digest) {
  const x = bigToBytes(d);
  const h1 = bigToBytes(mod(BigInt(`0x${bytesToHex(digest)}`), SECP_N));
  let v = new Uint8Array(KEY_BYTES).fill(0x01);
  let k = new Uint8Array(KEY_BYTES);
  k = await hmac(k, concat(v, Uint8Array.of(0x00), x, h1));
  v = await hmac(k, v);
  k = await hmac(k, concat(v, Uint8Array.of(0x01), x, h1));
  v = await hmac(k, v);
  for (;;) {
    v = await hmac(k, v);
    const candidate = BigInt(`0x${bytesToHex(v)}`);
    if (candidate >= 1n && candidate < SECP_N) yield candidate;
    k = await hmac(k, concat(v, Uint8Array.of(0x00)));
    v = await hmac(k, v);
  }
}

/**
 * Signs a text the way a wallet's "Sign message" does: EIP-191 hash, deterministic ECDSA, low s, v of 27 or 28.
 *
 * Only for the public test key on the demo page; see the file header.
 *
 * Args: message, text; privateKeyHex, 0x and 64 hex digits.
 * Returns: the 65-byte signature as 0x hex.
 * Raises: SignatureError for a key outside 1 to n-1 or not 32 bytes.
 */
export async function signPersonal(message, privateKeyHex) {
  if (typeof privateKeyHex !== 'string' || !/^0[xX][0-9a-fA-F]{64}$/.test(privateKeyHex)) throw new SignatureError('a private key is 0x and 64 hex digits');
  const d = BigInt(privateKeyHex);
  if (!(d >= 1n && d < SECP_N)) throw new SignatureError('a private key is 1 to n-1');
  const digest = personalMessageHash(message);
  const e = mod(BigInt(`0x${bytesToHex(digest)}`), SECP_N);
  for await (const k of nonces(d, digest)) {
    const point = pointMul(k, SECP_G);
    const r = mod(point[0], SECP_N);
    if (r === 0n) continue;
    let s = mod(modInv(k, SECP_N) * (e + r * d), SECP_N);
    if (s === 0n) continue;
    let recid = Number(point[1] & 1n) | (point[0] >= SECP_N ? 2 : 0);
    if (s > HALF_N) {
      s = SECP_N - s;
      recid ^= 1;
    }
    return `0x${bytesToHex(bigToBytes(r))}${bytesToHex(bigToBytes(s))}${(27 + recid).toString(16)}`;
  }
  throw new SignatureError('no nonce found');
}
