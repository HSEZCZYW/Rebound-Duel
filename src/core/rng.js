/**
 * 可复现的 32 位种子随机数生成器（Mulberry32）。
 * 所有影响对战结果的随机行为都必须使用对局内的同一个 RNG 实例。
 */
export const MAX_SEED = 0xffffffff;

export class RNG {
  constructor(seed = 1) {
    if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
      throw new RangeError(`种子必须是 0–${MAX_SEED} 的整数`);
    }
    this.initialSeed = seed >>> 0;
    this.state = seed >>> 0;
    this.draws = 0;
  }

  /** [0, 1) 均匀分布 */
  next() {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    this.draws += 1;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** [min, max) 浮点 */
  range(min, max) {
    return min + (max - min) * this.next();
  }

  /** [min, max] 闭区间整数 */
  int(min, max) {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (hi < lo) throw new RangeError(`非法随机整数范围 ${min}..${max}`);
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  pick(items) {
    if (!items.length) return undefined;
    return items[this.int(0, items.length - 1)];
  }

  reset() {
    this.state = this.initialSeed;
    this.draws = 0;
  }
}

/** 解析界面输入的种子；只接受 0–4294967295 的十进制整数。 */
export function parseSeed(input) {
  const text = String(input ?? '').trim();
  if (!/^\d+$/.test(text)) {
    return { ok: false, seed: null, error: '种子需为 0–4294967295 的整数' };
  }
  const num = Number(text);
  if (!Number.isSafeInteger(num) || num > MAX_SEED) {
    return { ok: false, seed: null, error: '种子需为 0–4294967295 的整数' };
  }
  return { ok: true, seed: num >>> 0, error: null };
}

export function normalizeSeed(seed) {
  const parsed = parseSeed(seed);
  if (!parsed.ok) throw new RangeError(parsed.error);
  return parsed.seed;
}

export function randomSeed() {
  const box = new Uint32Array(1);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(box);
    return box[0] >>> 0;
  }
  return Math.floor(Math.random() * 0x100000000) >>> 0;
}
