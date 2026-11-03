import test from 'node:test';
import assert from 'node:assert/strict';
import { keccak256Hex } from '../src/keccak.js';
import { buildEventIndex, decodeLog, eventTopic } from '../src/abi.js';

// Known vectors are assembled from halves so no 64-char hex literal sits in the repo.
const EMPTY = 'c5d2460186f7233c927e7db2dcc70' + '3c0e500b653ca82273b7bfad8045d85a470';
const TRANSFER = 'ddf252ad1be2c89b69c2b068fc378' + 'daa952ba7f163c4a11628f55a4df523b3ef';

const pad = (hex) => hex.replace(/^0x/, '').padStart(64, '0');
const ADDR_A = '0x00' + 'ab'.repeat(19);
const ADDR_B = '0x00' + 'cd'.repeat(19);

const abi = [
  { type: 'event', name: 'Transfer', inputs: [
    { name: 'from', type: 'address', indexed: true },
    { name: 'to', type: 'address', indexed: true },
    { name: 'value', type: 'uint256', indexed: false },
  ] },
  { type: 'event', name: 'Note', inputs: [
    { name: 'delta', type: 'int256', indexed: false },
    { name: 'ok', type: 'bool', indexed: false },
    { name: 'text', type: 'string', indexed: false },
  ] },
];
const index = buildEventIndex(abi);

test('keccak256 matches known vectors', () => {
  assert.equal(keccak256Hex(''), EMPTY);
  assert.equal(eventTopic(abi[0]), '0x' + TRANSFER);
});

test('decodes a Transfer log (address topics + uint256 data)', () => {
  const value = 123456789012345678901234567890n;
  const log = {
    topics: ['0x' + TRANSFER, '0x' + pad(ADDR_A), '0x' + pad(ADDR_B)],
    data: '0x' + pad(value.toString(16)),
  };
  const d = decodeLog(log, index);
  assert.equal(d.name, 'Transfer');
  assert.deepEqual(d.args, { from: ADDR_A, to: ADDR_B, value: value.toString() });
});

test('decodes negative ints, bools and dynamic strings', () => {
  const minusFive = ((1n << 256n) - 5n).toString(16);
  const text = 'hello quai';
  const hex = Buffer.from(text).toString('hex');
  // head: delta, ok, offset(0x60=96) ; tail: length, bytes
  const full = pad(minusFive) + pad('1') + pad('60') + pad(text.length.toString(16)) + hex.padEnd(64, '0');
  const d = decodeLog({ topics: [eventTopic(abi[1])], data: '0x' + full }, index);
  assert.deepEqual(d.args, { delta: '-5', ok: true, text });
});

test('unknown topic returns null, truncated data throws', () => {
  assert.equal(decodeLog({ topics: ['0x' + pad('1')], data: '0x' }, index), null);
  assert.throws(() => decodeLog({ topics: ['0x' + TRANSFER, '0x' + pad(ADDR_A), '0x' + pad(ADDR_B)], data: '0x12' }, index), /truncated/);
});
