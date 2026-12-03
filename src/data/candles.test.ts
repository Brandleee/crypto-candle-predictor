import { describe, expect, it } from 'vitest';
import { closedCandles, lastClosedOpenTime, mergeCandle, mergeCandles } from './candles';
import type { Candle } from './types';

const c = (t: number, close = 1, closed = true): Candle => ({
  openTime: t, closeTime: t + 59_999, open: 1, high: 2, low: 0.5, close, volume: 10, closed,
});

describe('mergeCandle', () => {
  it('ersetzt die laufende Kerze bei gleicher openTime', () => {
    const base = [c(0), c(60_000, 1, false)];
    const out = mergeCandle(base, c(60_000, 3, false));
    expect(out).toHaveLength(2);
    expect(out[1].close).toBe(3);
    expect(base[1].close).toBe(1); // unveränderlich
  });

  it('hängt neue Kerze an und schließt die vorherige', () => {
    const out = mergeCandle([c(0), c(60_000, 1, false)], c(120_000, 2, false));
    expect(out).toHaveLength(3);
    expect(out[1].closed).toBe(true);
    expect(lastClosedOpenTime(out)).toBe(60_000);
  });

  it('begrenzt die Länge', () => {
    const out = mergeCandle([c(0), c(60_000), c(120_000)], c(180_000), 3);
    expect(out.map((x) => x.openTime)).toEqual([60_000, 120_000, 180_000]);
  });

  it('ignoriert unbekannte alte Kerzen', () => {
    const base = [c(60_000)];
    expect(mergeCandle(base, c(0))).toBe(base);
  });
});

describe('mergeCandles / closedCandles', () => {
  it('füllt Lücken nach Reconnect und sortiert', () => {
    const out = mergeCandles([c(0), c(60_000, 1, false)], [c(60_000, 5), c(120_000, 1, false)]);
    expect(out.map((x) => x.openTime)).toEqual([0, 60_000, 120_000]);
    expect(out[1].close).toBe(5);
    expect(out[1].closed).toBe(true);
    expect(out[2].closed).toBe(false);
  });

  it('closedCandles entfernt nur die laufende Kerze', () => {
    expect(closedCandles([c(0), c(60_000, 1, false)])).toHaveLength(1);
    expect(closedCandles([c(0), c(60_000)])).toHaveLength(2);
  });
});
