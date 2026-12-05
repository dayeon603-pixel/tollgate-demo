/**
 * Address reading for the instant check: what kind of address was pasted, whether its own checksum
 * holds, and the key it is matched on. Runs with Web Crypto only; no network.
 *
 * Kinds: EVM (0x and 40 hex digits, EIP-55 case checked when the case is mixed), Tron (base58check,
 * version byte 0x41), Bitcoin base58 (P2PKH 0x00 and P2SH 0x05) and Bitcoin bech32 or bech32m
 * (bc1). Base58 addresses are case-sensitive, so they are matched exactly; EVM and bech32 addresses
 * are matched in lower case. An address that fails its own checksum is refused with a reason.
 */
import { keccak256Hex } from './keccak.js';

export const MAX_INPUT_LENGTH = 128;
export const KINDS = { evm: 'EVM', tron: 'Tron', btc: 'Bitcoin' };

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const BECH32_CONST = 1;
const BECH32M_CONST = 0x2bc830a3;
const BECH32_GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
const BTC_HRP = 'bc';
const BECH32_MAX_LENGTH = 90;
const TRON_VERSION = 0x41;
const BTC_VERSIONS = new Set([0x00, 0x05]);
const PAYLOAD_BYTES = 21;
const CHECKSUM_BYTES = 4;

const EVM_SHAPE = /^0x[0-9a-fA-F]{40}$/;
const BASE58_SHAPE = /^[1-9A-HJ-NP-Za-km-z]+$/;
const BECH32_SHAPE = /^bc1[02-9ac-hj-np-z]+$/;

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}

/** Decodes base58 text to bytes, or null when a character is outside the alphabet. */
export function base58Decode(text) {
  let value = 0n;
  for (const ch of text) {
    const digit = BASE58.indexOf(ch);
    if (digit < 0) return null;
    value = value * 58n + BigInt(digit);
  }
  const bytes = [];
  while (value > 0n) {
    bytes.unshift(Number(value & 0xffn));
    value >>= 8n;
  }
  let zeros = 0;
  while (zeros < text.length && text[zeros] === '1') zeros++;
  return Uint8Array.from([...new Array(zeros).fill(0), ...bytes]);
}

/** Decodes base58check. Returns the payload (version byte first) or null when the checksum fails. */
export async function base58CheckDecode(text) {
  const raw = base58Decode(text);
  if (!raw || raw.length <= CHECKSUM_BYTES) return null;
  const payload = raw.slice(0, -CHECKSUM_BYTES);
  const digest = await sha256(await sha256(payload));
  for (let i = 0; i < CHECKSUM_BYTES; i++) if (digest[i] !== raw[payload.length + i]) return null;
  return payload;
}

function bech32Polymod(values) {
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= BECH32_GEN[i];
  }
  return chk >>> 0;
}

/** Splits 5-bit groups into bytes (the witness program). Returns null on bad padding. */
function fromFiveBits(groups) {
  let acc = 0;
  let bits = 0;
  const out = [];
  for (const g of groups) {
    acc = (acc << 5) | g;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
    acc &= (1 << bits) - 1;
  }
  return bits >= 5 || acc !== 0 ? null : out;
}

/**
 * Checks a lower-case bc1 address: bech32 for witness version 0 and bech32m for later versions.
 * Returns true when the checksum, version and program length are valid.
 */
export function bech32Valid(text) {
  if (text.length < 14 || text.length > BECH32_MAX_LENGTH || !BECH32_SHAPE.test(text)) return false;
  const data = [...text.slice(BTC_HRP.length + 1)].map((ch) => BECH32.indexOf(ch));
  const hrpValues = [...BTC_HRP].map((ch) => ch.charCodeAt(0));
  const values = [...hrpValues.map((v) => v >> 5), 0, ...hrpValues.map((v) => v & 31), ...data];
  const polymod = bech32Polymod(values);
  const version = data[0];
  if (version > 16) return false;
  if (polymod !== (version === 0 ? BECH32_CONST : BECH32M_CONST)) return false;
  const program = fromFiveBits(data.slice(1, -6));
  if (!program || program.length < 2 || program.length > 40) return false;
  return version !== 0 || program.length === 20 || program.length === 32;
}

/** True when a mixed-case 0x address matches the EIP-55 checksum case. */
export function eip55Valid(address) {
  const body = address.slice(2);
  const hash = keccak256Hex(new TextEncoder().encode(body.toLowerCase()));
  return [...body].every((ch, i) => (/[a-f]/i.test(ch) ? (parseInt(hash[i], 16) >= 8) === (ch === ch.toUpperCase()) : true));
}

/** The key a list entry or a pasted address is matched on. Case is folded only where the format allows. */
export function matchKey(address) {
  if (EVM_SHAPE.test(address) || /^bc1/i.test(address)) return address.toLowerCase();
  return address;
}

/** Indexes list entries by match key. Returns a Map from key to the entries on that address. */
export function buildIndex(entries) {
  const index = new Map();
  for (const entry of entries) {
    const key = matchKey(entry.address);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(entry);
  }
  return index;
}

const fail = (error) => ({ ok: false, error });

/**
 * Reads what a person pasted.
 *
 * Args: raw, the text from the box.
 * Returns: { ok: true, kind, label, address, key, notes } where address is the form that is
 *   screened and signed, or { ok: false, error } with a plain message for the person.
 */
export async function readAddress(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  const text = /^0x/i.test(trimmed) ? `0x${trimmed.slice(2)}` : trimmed;
  if (!text) return fail('Paste an address to check.');
  if (text.length > MAX_INPUT_LENGTH) return fail(`That is longer than ${MAX_INPUT_LENGTH} characters, so it is not an address.`);
  if (/\s/.test(text)) return fail('An address has no spaces. Paste one address at a time.');
  if (/^0x/i.test(text)) {
    if (!EVM_SHAPE.test(text)) return fail('An EVM address is 0x followed by 40 hex digits (0 to 9, a to f). This one is the wrong length or has other characters.');
    const mixed = text.slice(2) !== text.slice(2).toLowerCase() && text.slice(2) !== text.slice(2).toUpperCase();
    if (mixed && !eip55Valid(text)) return fail('The upper and lower case in this address fails its EIP-55 checksum, so it was probably mistyped. Paste it in all lower case to skip the check.');
    const address = `0x${text.slice(2).toLowerCase()}`;
    return { ok: true, kind: 'evm', label: KINDS.evm, address, key: address, notes: [mixed ? 'EIP-55 checksum valid' : 'Lower case, no checksum to check'] };
  }
  if (/^bc1/i.test(text)) {
    if (text !== text.toLowerCase() && text !== text.toUpperCase()) return fail('A bech32 address is all lower case or all upper case. This one mixes both.');
    const lower = text.toLowerCase();
    if (!bech32Valid(lower)) return fail('This looks like a Bitcoin bc1 address but its checksum does not hold, so it was probably mistyped.');
    return { ok: true, kind: 'btc', label: `${KINDS.btc} (bech32)`, address: lower, key: lower, notes: ['bech32 checksum valid'] };
  }
  if (BASE58_SHAPE.test(text) && /^[T13]/.test(text)) {
    const payload = await base58CheckDecode(text);
    if (text[0] === 'T') {
      if (!payload || payload.length !== PAYLOAD_BYTES || payload[0] !== TRON_VERSION) return fail('This looks like a Tron address but its checksum does not hold, so it was probably mistyped.');
      return { ok: true, kind: 'tron', label: KINDS.tron, address: text, key: text, notes: ['base58check checksum valid'] };
    }
    if (!payload || payload.length !== PAYLOAD_BYTES || !BTC_VERSIONS.has(payload[0])) return fail('This looks like a Bitcoin address but its checksum does not hold, so it was probably mistyped.');
    return { ok: true, kind: 'btc', label: `${KINDS.btc} (base58)`, address: text, key: text, notes: ['base58check checksum valid'] };
  }
  return fail('This is not an EVM (0x...), Tron (T...) or Bitcoin (1..., 3... or bc1...) address. Other chains are not checked here.');
}
