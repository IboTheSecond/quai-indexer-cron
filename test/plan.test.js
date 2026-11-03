import test from 'node:test';
import assert from 'node:assert/strict';
import { nextWindow, planWindows, backoffDelay, createBudget, advanceCursor, isRetryable, isRangeError } from '../src/plan.js';

test('windows never exceed size and never cross head', () => {
  for (const [from, head, size] of [[1, 10, 3], [100, 100, 500], [5, 5000, 500], [7, 8, 1], [1, 1499, 500]]) {
    const ws = planWindows(from, head, size);
    for (const w of ws) {
      assert.ok(w.to - w.from + 1 <= size, 'size');
      assert.ok(w.to <= head, 'head');
      assert.ok(w.from <= w.to);
    }
    assert.equal(ws[0].from, from);
    assert.equal(ws.at(-1).to, head);
    for (let i = 1; i < ws.length; i++) assert.equal(ws[i].from, ws[i - 1].to + 1, 'contiguous');
  }
});

test('no window when caught up or bad size', () => {
  assert.equal(nextWindow(11, 10, 500), null);
  assert.equal(nextWindow(1, 10, 0), null);
  assert.deepEqual(planWindows(11, 10, 5), []);
});

test('backoff doubles, is capped, and stays inside the jitter band', () => {
  const hi = (a, o = {}) => backoffDelay(a, { rand: () => 0.999999, ...o });
  const lo = (a, o = {}) => backoffDelay(a, { rand: () => 0, ...o });
  assert.deepEqual([0, 1, 2, 3].map((a) => hi(a)), [399, 799, 1599, 3199]);
  assert.equal(lo(0), 200);
  assert.equal(hi(10), 7999); // capped at 8000
  assert.equal(lo(10), 4000);
  assert.ok(hi(0, { concurrent: true }) > hi(0), 'concurrent errors wait longer');
  for (let a = 0; a < 8; a++) {
    const d = backoffDelay(a);
    const ceil = Math.min(8000, 400 * 2 ** a);
    assert.ok(d >= ceil / 2 && d <= ceil);
  }
});

test('error classification', () => {
  assert.ok(isRetryable('too many concurrent log queries'));
  assert.ok(isRetryable('HTTP 503'));
  assert.ok(!isRetryable('execution reverted'));
  assert.ok(isRangeError('block range too large'));
  assert.ok(!isRangeError('too many concurrent log queries'));
});

test('cursor never regresses', () => {
  assert.equal(advanceCursor(100, 90), 100);
  assert.equal(advanceCursor(100, 100), 100);
  assert.equal(advanceCursor(100, 150), 150);
  assert.equal(advanceCursor(100, NaN), 100);
});

test('budget expires on a fake clock', () => {
  let t = 1000;
  const b = createBudget(25000, () => t);
  assert.equal(b.expired(), false);
  t += 23400;
  assert.equal(b.expired(1500), false);
  t += 100;
  assert.equal(b.expired(1500), true);
  t += 5000;
  assert.equal(b.expired(), true);
  assert.equal(b.remaining(), 0);
});
