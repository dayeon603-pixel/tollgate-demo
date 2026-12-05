/**
 * Keccak-256 (the original Keccak padding that Ethereum uses, not NIST SHA3-256). Needed only to
 * check the EIP-55 mixed-case checksum of an EVM address, because Web Crypto has no Keccak.
 */
const MASK = (1n << 64n) - 1n;
const RATE_BYTES = 136;
const ROUNDS = 24;
const ROTATIONS = [
  [0, 36, 3, 41, 18],
  [1, 44, 10, 45, 2],
  [62, 6, 43, 15, 61],
  [28, 55, 25, 21, 56],
  [27, 20, 39, 8, 14],
];

/** Round constants, generated from the degree-8 LFSR in the Keccak spec. */
const ROUND_CONSTANTS = (() => {
  const out = [];
  let lfsr = 1;
  const step = () => {
    const bit = lfsr & 1;
    lfsr = lfsr & 0x80 ? ((lfsr << 1) ^ 0x71) & 0xff : (lfsr << 1) & 0xff;
    return bit;
  };
  for (let round = 0; round < ROUNDS; round++) {
    let constant = 0n;
    for (let j = 0; j < 7; j++) if (step()) constant |= 1n << BigInt((1 << j) - 1);
    out.push(constant);
  }
  return out;
})();

const rotl = (x, n) => (n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & MASK);

function permute(state) {
  for (let round = 0; round < ROUNDS; round++) {
    const c = [0, 1, 2, 3, 4].map((x) => state[x] ^ state[x + 5] ^ state[x + 10] ^ state[x + 15] ^ state[x + 20]);
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) state[x + y] ^= d;
    }
    const b = new Array(25).fill(0n);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(state[x + 5 * y], ROTATIONS[x][y]);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) state[x + 5 * y] = b[x + 5 * y] ^ (~b[((x + 1) % 5) + 5 * y] & MASK & b[((x + 2) % 5) + 5 * y]);
    state[0] ^= ROUND_CONSTANTS[round];
  }
}

/**
 * Args: bytes, a Uint8Array.
 * Returns: the 32-byte digest as lower-case hex.
 */
export function keccak256Hex(bytes) {
  const padded = new Uint8Array(Math.ceil((bytes.length + 1) / RATE_BYTES) * RATE_BYTES);
  padded.set(bytes);
  padded[bytes.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const state = new Array(25).fill(0n);
  for (let offset = 0; offset < padded.length; offset += RATE_BYTES) {
    for (let lane = 0; lane < RATE_BYTES / 8; lane++) {
      let word = 0n;
      for (let i = 7; i >= 0; i--) word = (word << 8n) | BigInt(padded[offset + lane * 8 + i]);
      state[lane] ^= word;
    }
    permute(state);
  }
  let hex = '';
  for (let lane = 0; lane < 4; lane++) for (let i = 0; i < 8; i++) hex += Number((state[lane] >> BigInt(8 * i)) & 0xffn).toString(16).padStart(2, '0');
  return hex;
}
