import { describe, expect, it } from 'vitest';
import { gaussian, rng } from '../test/helpers';
import {
  EWMA_LAMBDA,
  backtestVolatility,
  classifyRegime,
  ewmaModel,
  fitGarch,
  forecastSigma,
  priceBand,
  selectVolModel,
  varianceSeries,
} from './volatility';

function simulateGarch(n: number, omega: number, alpha: number, beta: number, seed = 11): number[] {
  const g = gaussian(rng(seed));
  let v = omega / (1 - alpha - beta);
  const r: number[] = [];
  for (let t = 0; t < n; t++) {
    const x = Math.sqrt(v) * g();
    r.push(x);
    v = omega + alpha * x * x + beta * v;
  }
  return r;
}

describe('varianceSeries', () => {
  it('folgt der Rekursion σ²ₜ₊₁ = ω + α·rₜ² + β·σ²ₜ', () => {
    const v = varianceSeries([0.1, -0.2], { omega: 0.01, alpha: 0.1, beta: 0.8, initVar: 0.05 });
    expect(v[0]).toBe(0.05);
    expect(v[1]).toBeCloseTo(0.01 + 0.1 * 0.01 + 0.8 * 0.05, 12);
    expect(v[2]).toBeCloseTo(0.01 + 0.1 * 0.04 + 0.8 * v[1], 12);
  });

  it('EWMA nutzt λ = 0,94', () => {
    const m = ewmaModel([0.01, 0.02, -0.01]);
    expect(m.beta).toBe(EWMA_LAMBDA);
    expect(m.alpha).toBeCloseTo(1 - EWMA_LAMBDA);
    expect(m.omega).toBe(0);
  });
});

describe('GARCH(1,1)', () => {
  const r = simulateGarch(4000, 2e-6, 0.1, 0.85);

  it('schätzt die Parameter simulierter Daten', () => {
    const m = fitGarch(r)!;
    expect(m.alpha).toBeGreaterThan(0.06);
    expect(m.alpha).toBeLessThan(0.15);
    expect(m.beta).toBeGreaterThan(0.78);
    expect(m.beta).toBeLessThan(0.92);
  });

  it('wird gegenüber EWMA bevorzugt, wenn es besser passt', () => {
    const m = selectVolModel(r);
    expect(m.method).toBe('GARCH(1,1)');
    expect(m.nll).toBeLessThanOrEqual(ewmaModel(r).nll);
  });

  it('fällt bei zu wenig Daten auf EWMA zurück', () => {
    expect(fitGarch(r.slice(0, 20))).toBeNull();
    expect(selectVolModel(r.slice(0, 20)).method).toBe('EWMA');
  });

  it('ist im Walk-forward-Backtest gut kalibriert (≈68 % / 95 %)', () => {
    const bt = backtestVolatility(r)!;
    expect(bt.n).toBe(2000);
    expect(bt.coverage68).toBeGreaterThan(0.64);
    expect(bt.coverage68).toBeLessThan(0.72);
    expect(bt.coverage95).toBeGreaterThan(0.93);
    expect(bt.coverage95).toBeLessThan(0.97);
  });

  it('prognostiziert nach einem Schock höhere Volatilität', () => {
    const m = selectVolModel(r);
    const calm = forecastSigma([...r, 0], m);
    const shock = forecastSigma([...r, 0.05], m);
    expect(shock).toBeGreaterThan(calm * 1.5);
  });
});

describe('Bänder und Regime', () => {
  it('berechnet symmetrische Log-Bänder', () => {
    const [lo, hi] = priceBand(100, 0.01, 1);
    expect(lo).toBeCloseTo(100 * Math.exp(-0.01));
    expect(hi).toBeCloseTo(100 * Math.exp(0.01));
    expect(Math.log(hi / 100)).toBeCloseTo(-Math.log(lo / 100));
  });

  it('klassifiziert das Regime relativ zum 30-Tage-Schnitt', () => {
    expect(classifyRegime(0.5, 1, 'x')!.level).toBe('ruhig');
    expect(classifyRegime(1, 1, 'x')!.level).toBe('normal');
    expect(classifyRegime(1.5, 1, 'x')!.level).toBe('hoch');
    expect(classifyRegime(1, 0, 'x')).toBeNull();
  });
});
