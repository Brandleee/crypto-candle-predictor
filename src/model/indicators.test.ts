import { describe, expect, it } from 'vitest';
import { ema, logReturns, macd, rsi, sma } from './indicators';

describe('sma', () => {
  it('berechnet gleitende Mittelwerte mit NaN-Vorlauf', () => {
    const out = sma([1, 2, 3, 4, 5], 3);
    expect(out.slice(0, 2).every(Number.isNaN)).toBe(true);
    expect(out.slice(2)).toEqual([2, 3, 4]);
  });
});

describe('ema', () => {
  it('startet mit dem SMA und glättet mit α = 2/(n+1)', () => {
    const out = ema([2, 4, 6, 8, 10], 3);
    expect(out[1]).toBeNaN();
    expect(out[2]).toBe(4); // SMA(2,4,6)
    expect(out[3]).toBe(8 * 0.5 + 4 * 0.5); // α = 0.5
    expect(out[4]).toBe(10 * 0.5 + 6 * 0.5);
  });

  it('überspringt führende NaN', () => {
    const out = ema([NaN, NaN, 3, 3, 3, 3], 2);
    expect(out[2]).toBeNaN();
    expect(out[3]).toBe(3);
    expect(out[5]).toBe(3);
  });

  it('ist konstant bei konstanter Reihe', () => {
    ema(new Array(30).fill(7), 10).slice(9).forEach((v) => expect(v).toBeCloseTo(7, 12));
  });
});

describe('rsi (Wilder)', () => {
  // Referenzbeispiel von StockCharts (dort mit gerundeten Zwischenwerten: 70.53, 66.32, …).
  // Exakt: Ø-Gewinn 3.34/14, Ø-Verlust 1.40/14 → RS = 2.3857 → RSI = 70.464
  const closes = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.0, 46.03, 46.41, 46.22, 45.64];
  const expected = [70.53, 66.32, 66.55, 69.41, 66.36, 57.97];

  it('stimmt mit den Referenzwerten überein', () => {
    const out = rsi(closes, 14);
    expect(out.slice(0, 14).every(Number.isNaN)).toBe(true);
    expect(out[14]).toBeCloseTo(100 - 100 / (1 + 3.34 / 1.4), 8);
    expected.forEach((v, i) => expect(Math.abs(out[14 + i] - v)).toBeLessThan(0.1));
  });

  it('liefert 100 bei nur steigenden und 0 bei nur fallenden Kursen', () => {
    const up = Array.from({ length: 20 }, (_, i) => 10 + i);
    expect(rsi(up)[19]).toBe(100);
    expect(rsi(up.slice().reverse())[19]).toBe(0);
    expect(rsi(new Array(20).fill(5))[19]).toBe(50);
  });
});

describe('macd', () => {
  it('ergibt auf einer linearen Reihe exakt den EMA-Verzögerungsunterschied', () => {
    // Steigung 1: EMA(n) liegt (n-1)/2 hinter dem Kurs → MACD = 12.5 − 5.5 = 7, Histogramm = 0
    const closes = Array.from({ length: 100 }, (_, i) => 100 + i);
    const { macd: line, signal, histogram } = macd(closes);
    expect(line[24]).toBeNaN();
    expect(line[25]).toBeCloseTo(7, 10);
    expect(signal[33]).toBeCloseTo(7, 10);
    expect(histogram[32]).toBeNaN();
    expect(histogram[99]).toBeCloseTo(0, 10);
  });

  it('Histogramm ist positiv nach Beschleunigung nach oben', () => {
    const closes = [...new Array(60).fill(100), ...Array.from({ length: 10 }, (_, i) => 100 + (i + 1) * 2)];
    expect(macd(closes).histogram[69]).toBeGreaterThan(0);
  });
});

describe('logReturns', () => {
  it('berechnet ln(cₜ / cₜ₋₁)', () => {
    const r = logReturns([100, 110, 99]);
    expect(r[0]).toBeNaN();
    expect(r[1]).toBeCloseTo(Math.log(1.1));
    expect(r[2]).toBeCloseTo(Math.log(0.9));
  });
});
