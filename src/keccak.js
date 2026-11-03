// Dependency-free Keccak-256 (the Ethereum/Quai variant, 0x01 padding, NOT NIST SHA3).
const MASK = (1n << 64n) - 1n;
const rotl = (v, n) => (n === 0 ? v : ((v << BigInt(n)) | (v >> BigInt(64 - n))) & MASK);

const RC = (() => {
  const lfsr = (t) => {
    if (t % 255 === 0) return 1;
    let r = 1;
    for (let i = 1; i <= t % 255; i++) {
      r <<= 1;
      if (r & 0x100) r ^= 0x171;
    }
    return r & 1;
  };
  const out = [];
  for (let ir = 0; ir < 24; ir++) {
    let c = 0n;
    for (let j = 0; j < 7; j++) if (lfsr(j + 7 * ir)) c |= 1n << BigInt((1 << j) - 1);
    out.push(c);
  }
  return out;
})();

function permute(A) {
  for (let round = 0; round < 24; round++) {
    const C = new Array(5);
    for (let x = 0; x < 5; x++) C[x] = A[x] ^ A[x + 5] ^ A[x + 10] ^ A[x + 15] ^ A[x + 20];
    for (let x = 0; x < 5; x++) {
      const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1);
      for (let y = 0; y < 5; y++) A[x + 5 * y] ^= D;
    }
    let x = 1;
    let y = 0;
    let cur = A[1];
    for (let t = 0; t < 24; t++) {
      [x, y] = [y, (2 * x + 3 * y) % 5];
      const tmp = A[x + 5 * y];
      A[x + 5 * y] = rotl(cur, (((t + 1) * (t + 2)) / 2) % 64);
      cur = tmp;
    }
    for (let yy = 0; yy < 5; yy++) {
      const T = A.slice(5 * yy, 5 * yy + 5);
      for (let xx = 0; xx < 5; xx++) A[xx + 5 * yy] = T[xx] ^ (~T[(xx + 1) % 5] & MASK & T[(xx + 2) % 5]);
    }
    A[0] ^= RC[round];
  }
}

/** @param {Uint8Array|string} input utf8 string or bytes. @returns {string} 64 hex chars, no 0x. */
export function keccak256Hex(input) {
  const data = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  const rate = 136;
  const padded = new Uint8Array(Math.ceil((data.length + 1) / rate) * rate);
  padded.set(data);
  padded[data.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const A = new Array(25).fill(0n);
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n;
      for (let b = 7; b >= 0; b--) lane = (lane << 8n) | BigInt(padded[off + i * 8 + b]);
      A[i] ^= lane;
    }
    permute(A);
  }
  let hex = '';
  for (let i = 0; i < 4; i++) {
    for (let b = 0; b < 8; b++) hex += Number((A[i] >> BigInt(8 * b)) & 0xffn).toString(16).padStart(2, '0');
  }
  return hex;
}
