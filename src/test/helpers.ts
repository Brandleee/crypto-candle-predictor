import type { Candle } from '../data/types';

/** Deterministischer Zufallsgenerator (mulberry32) für reproduzierbare Tests. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function gaussian(rand: () => number): () => number {
  return () => Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand());
}

/** Random-Walk-Kerzen mit plausiblen OHLCV-Werten. */
export function randomCandles(n: number, seed = 1, sigma = 0.01): Candle[] {
  const rand = rng(seed);
  const g = gaussian(rand);
  const out: Candle[] = [];
  let price = 100;
  for (let i = 0; i < n; i++) {
    const open = price;
    const close = open * Math.exp(sigma * g());
    const high = Math.max(open, close) * (1 + rand() * sigma);
    const low = Math.min(open, close) * (1 - rand() * sigma);
    out.push({ openTime: i * 60_000, closeTime: i * 60_000 + 59_999, open, high, low, close, volume: 50 + rand() * 100, closed: true });
    price = close;
  }
  return out;
}
