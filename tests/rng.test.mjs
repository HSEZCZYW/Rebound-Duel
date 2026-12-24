import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_SEED, RNG, normalizeSeed, parseSeed, randomSeed } from '../src/core/rng.js';

test('RNG：相同种子产生完全相同的序列，不同种子产生不同序列', () => {
  const a = new RNG(20261222);
  const b = new RNG(20261222);
  const c = new RNG(20261223);
  const seqA = Array.from({ length: 200 }, () => a.next());
  const seqB = Array.from({ length: 200 }, () => b.next());
  const seqC = Array.from({ length: 200 }, () => c.next());
  assert.deepEqual(seqA, seqB);
  assert.notDeepEqual(seqA, seqC);
  assert.ok(seqA.every((v) => v >= 0 && v < 1));
  assert.equal(a.draws, 200);
});

test('RNG：reset 回到初始状态，range/int 边界正确', () => {
  const rng = new RNG(7);
  const first = Array.from({ length: 20 }, () => rng.next());
  rng.reset();
  const second = Array.from({ length: 20 }, () => rng.next());
  assert.deepEqual(first, second);

  const seen = new Set();
  for (let i = 0; i < 4000; i += 1) {
    const n = rng.int(1, 4);
    assert.ok(Number.isInteger(n) && n >= 1 && n <= 4);
    seen.add(n);
    const r = rng.range(-0.5, 0.5);
    assert.ok(r >= -0.5 && r < 0.5);
  }
  assert.deepEqual([...seen].sort(), [1, 2, 3, 4]);
});

test('RNG：seed 0 与最大 32 位种子可用，越界/非法种子抛错', () => {
  assert.equal(new RNG(0).next() >= 0, true);
  assert.equal(new RNG(MAX_SEED).initialSeed, MAX_SEED);
  assert.throws(() => new RNG(-1), RangeError);
  assert.throws(() => new RNG(MAX_SEED + 1), RangeError);
  assert.throws(() => new RNG(1.5), RangeError);
});

test('种子解析：十进制整数 0–4294967295，拒绝小数、负数、字母与空值', () => {
  assert.deepEqual(parseSeed('0'), { ok: true, seed: 0, error: null });
  assert.deepEqual(parseSeed(' 20261222 '), { ok: true, seed: 20261222, error: null });
  assert.deepEqual(parseSeed(String(MAX_SEED)), { ok: true, seed: MAX_SEED, error: null });
  for (const bad of ['', 'abc', '-1', '1.5', '4294967296', '12a', null, undefined]) {
    const parsed = parseSeed(bad);
    assert.equal(parsed.ok, false, `应拒绝 ${String(bad)}`);
    assert.equal(parsed.seed, null);
    assert.match(parsed.error, /整数/);
  }
  assert.equal(normalizeSeed('42'), 42);
  assert.throws(() => normalizeSeed('4.2'), RangeError);
});

test('随机新种子返回 32 位无符号整数', () => {
  for (let i = 0; i < 20; i += 1) {
    const seed = randomSeed();
    assert.ok(Number.isInteger(seed) && seed >= 0 && seed <= MAX_SEED);
  }
});
