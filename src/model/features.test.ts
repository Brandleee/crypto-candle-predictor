import { describe, expect, it } from 'vitest';
import type { Candle } from '../data/types';
import { randomCandles } from '../test/helpers';
import { FEATURES, WARMUP, buildDataset, computeFeatures } from './features';
import { ema } from './indicators';

describe('computeFeatures', () => {
  const candles = randomCandles(200, 7);
  const feats = computeFeatures(candles);

  it('liefert null während der Warmup-Phase und danach vollständige Vektoren', () => {
    expect(feats.slice(0, WARMUP).every((f) => f === null)).toBe(true);
    expect(feats[WARMUP]).not.toBeNull();
    expect(feats[WARMUP]!).toHaveLength(FEATURES.length);
  });

  it('hat keinen Look-ahead: Features auf einem Präfix sind identisch', () => {
    for (const cut of [60, 120, 199]) {
      const prefix = computeFeatures(candles.slice(0, cut + 1));
      expect(prefix[cut]).toEqual(feats[cut]);
    }
  });

  it('ändert vergangene Features nicht, wenn sich die Zukunft ändert', () => {
    const changed = candles.map((c, i) => (i > 150 ? { ...c, close: c.close * 3, high: c.high * 3 } : c));
    const f2 = computeFeatures(changed);
    expect(f2[150]).toEqual(feats[150]);
  });

  it('berechnet Returns, EMA-Abstand und Kerzenform korrekt', () => {
    const i = 120;
    const f = feats[i]!;
    const c = candles[i];
    const closes = candles.map((x) => x.close);
    expect(f[0]).toBeCloseTo(Math.log(c.close / candles[i - 1].close), 12);
    expect(f[1]).toBeCloseTo(Math.log(c.close / candles[i - 3].close), 12);
    expect(f[2]).toBeCloseTo(Math.log(c.close / candles[i - 5].close), 12);
    expect(f[5]).toBeCloseTo(c.close / ema(closes, 20)[i] - 1, 12);
    const range = c.high - c.low;
    expect(f[8]).toBeCloseTo((c.close - c.open) / range, 12);
    expect(f[8] ** 2).toBeLessThanOrEqual(1);
    // Körper + beide Dochte = gesamte Spanne
    expect(Math.abs(f[8]) + f[9] + f[10]).toBeCloseTo(1, 12);
  });

  it('erkennt hohes Volumen', () => {
    const c = candles.slice(0, 100).map((x) => ({ ...x, volume: 100 }));
    c[99] = { ...c[99], volume: 1000 };
    const f = computeFeatures(c)[99]!;
    // SMA20 = (19·100 + 1000)/20 = 145 → ln(1000/145)
    expect(f[7]).toBeCloseTo(Math.log(1000 / 145), 6);
  });

  it('setzt Körper/Dochte bei High = Low auf 0', () => {
    const flat = candles.slice(0, 60).map((x) => ({ ...x }));
    flat[59] = { ...flat[59], open: 100, close: 100, high: 100, low: 100 };
    const f = computeFeatures(flat)[59]!;
    expect([f[8], f[9], f[10]]).toEqual([0, 0, 0]);
  });
});

describe('buildDataset', () => {
  it('verwendet die Farbe der FOLGENDEN Kerze als Label und lässt Dojis aus', () => {
    const candles: Candle[] = randomCandles(80, 3);
    candles[70] = { ...candles[70], close: candles[70].open }; // Doji
    const ds = buildDataset(candles);
    expect(ds.index[0]).toBe(WARMUP);
    expect(ds.index).not.toContain(69); // Label wäre Doji 70
    expect(ds.index).not.toContain(79); // letzte Kerze hat kein Label
    ds.index.forEach((i, k) => expect(ds.y[k]).toBe(candles[i + 1].close > candles[i + 1].open ? 1 : 0));
    expect(ds.X).toHaveLength(ds.y.length);
  });
});
