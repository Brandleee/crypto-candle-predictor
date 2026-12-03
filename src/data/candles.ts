import type { Candle } from './types';

/**
 * Fügt eine (Live-)Kerze in eine nach openTime sortierte Liste ein und gibt eine
 * neue Liste zurück:
 *  - gleiche openTime wie die letzte Kerze → ersetzen (laufendes Update)
 *  - neuere openTime → vorherige Kerze als abgeschlossen markieren und anhängen
 *  - ältere openTime → vorhandene Kerze ersetzen (verspätetes Update)
 */
export function mergeCandle(candles: Candle[], c: Candle, maxLength = Infinity): Candle[] {
  const n = candles.length;
  if (n === 0) return [c];
  const last = candles[n - 1];
  if (c.openTime === last.openTime) {
    const out = candles.slice();
    out[n - 1] = c;
    return out;
  }
  if (c.openTime > last.openTime) {
    const out = candles.slice(Math.max(0, n + 1 - maxLength));
    const li = out.length - 1;
    if (!out[li].closed) out[li] = { ...out[li], closed: true };
    out.push(c);
    return out;
  }
  const idx = candles.findIndex((x) => x.openTime === c.openTime);
  if (idx === -1) return candles;
  const out = candles.slice();
  out[idx] = c;
  return out;
}

/** Vereinigt zwei Kerzenlisten (z. B. nach einem Reconnect); `incoming` gewinnt bei gleicher openTime. */
export function mergeCandles(existing: Candle[], incoming: Candle[], maxLength = Infinity): Candle[] {
  const map = new Map<number, Candle>();
  for (const c of existing) map.set(c.openTime, c);
  for (const c of incoming) map.set(c.openTime, c);
  const out = [...map.values()].sort((a, b) => a.openTime - b.openTime);
  for (let i = 0; i < out.length - 1; i++) {
    if (!out[i].closed) out[i] = { ...out[i], closed: true };
  }
  return out.length > maxLength ? out.slice(out.length - maxLength) : out;
}

/** Nur abgeschlossene Kerzen (die laufende Kerze am Ende wird weggelassen). */
export function closedCandles(candles: Candle[]): Candle[] {
  let end = candles.length;
  while (end > 0 && !candles[end - 1].closed) end--;
  return end === candles.length ? candles : candles.slice(0, end);
}

export function lastClosedOpenTime(candles: Candle[]): number | null {
  for (let i = candles.length - 1; i >= 0; i--) if (candles[i].closed) return candles[i].openTime;
  return null;
}

export const isGreen = (c: Candle): boolean => c.close > c.open;
export const isDoji = (c: Candle): boolean => c.close === c.open;
