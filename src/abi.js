// Minimal, dependency-free event decoder. Supports address, bool, uintN, intN, bytesN,
// string and bytes. Arrays/tuples are not supported (the raw log is still stored).
import { keccak256Hex } from './keccak.js';

export const eventSignature = (f) => `${f.name}(${f.inputs.map((i) => i.type).join(',')})`;
export const eventTopic = (f) => '0x' + keccak256Hex(eventSignature(f));

/** Index ABI event fragments by topic0. */
export function buildEventIndex(abi) {
  const map = new Map();
  for (const f of abi) {
    if (f.type !== 'event' || f.anonymous) continue;
    map.set(eventTopic(f), f);
  }
  return map;
}

const strip = (h) => (h.startsWith('0x') ? h.slice(2) : h);

function decodeStatic(type, word) {
  if (type === 'address') return '0x' + word.slice(24).toLowerCase();
  if (type === 'bool') return BigInt('0x' + word) !== 0n;
  if (/^uint\d*$/.test(type)) return BigInt('0x' + word).toString();
  if (/^int\d*$/.test(type)) {
    const bits = type === 'int' ? 256 : Number(type.slice(3));
    let v = BigInt('0x' + word);
    if (v >> 255n) v -= 1n << 256n; // words are sign-extended to 256 bits
    const lim = 1n << BigInt(bits - 1);
    if (v < -lim || v >= lim) throw new Error(`int out of range for ${type}`);
    return v.toString();
  }
  const m = /^bytes(\d+)$/.exec(type);
  if (m) return '0x' + word.slice(0, Number(m[1]) * 2);
  throw new Error(`unsupported type ${type}`);
}

const isDynamic = (t) => t === 'string' || t === 'bytes';

function decodeDynamic(type, data, offsetWord) {
  const off = Number(BigInt('0x' + offsetWord)) * 2;
  const len = Number(BigInt('0x' + data.slice(off, off + 64))) * 2;
  const body = data.slice(off + 64, off + 64 + len);
  if (body.length !== len) throw new Error('truncated dynamic data');
  if (type === 'bytes') return '0x' + body;
  return new TextDecoder().decode(Uint8Array.from(body.match(/../g) || [], (b) => parseInt(b, 16)));
}

/** @returns {{name:string, args:Object}|null} null when topic0 is unknown. Throws on malformed data. */
export function decodeLog(log, index) {
  const frag = index.get(String(log.topics[0]).toLowerCase());
  if (!frag) return null;
  const data = strip(log.data || '0x');
  const args = {};
  let topicPos = 1;
  let headPos = 0;
  frag.inputs.forEach((inp, i) => {
    const key = inp.name || `arg${i}`;
    if (inp.indexed) {
      const t = log.topics[topicPos++];
      if (t === undefined) throw new Error('missing indexed topic');
      // Indexed dynamic types are stored as a hash; the value itself is unrecoverable.
      args[key] = isDynamic(inp.type) ? t : decodeStatic(inp.type, strip(t));
    } else {
      const word = data.slice(headPos * 64, headPos * 64 + 64);
      if (word.length !== 64) throw new Error('truncated log data');
      headPos++;
      args[key] = isDynamic(inp.type) ? decodeDynamic(inp.type, data, word) : decodeStatic(inp.type, word);
    }
  });
  return { name: frag.name, args };
}
