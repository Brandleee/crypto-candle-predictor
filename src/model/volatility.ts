/**
 * Volatilitätsprognose für die Log-Rendite der nächsten Kerze.
 *
 * Beide Modelle nutzen dieselbe Rekursion
 *     σ²ₜ₊₁ = ω + α·rₜ² + β·σ²ₜ
 *  - GARCH(1,1): α, β per Gauß-Maximum-Likelihood, ω = (1 − α − β)·v̄
 *    (Variance Targeting, v̄ = mittleres rₜ² der Trainingsdaten)
 *  - EWMA (RiskMetrics): ω = 0, α = 1 − λ, β = λ mit λ = 0,94 – Fallback, wenn
 *    GARCH nicht sinnvoll konvergiert oder die Daten nicht besser erklärt.
 */

export type VolMethod = 'GARCH(1,1)' | 'EWMA';

export interface VolModel {
  method: VolMethod;
  omega: number;
  alpha: number;
  beta: number;
  /** Startwert der Varianz-Rekursion (aus den Trainingsdaten) */
  initVar: number;
  /** mittlere negative Log-Likelihood pro Beobachtung */
  nll: number;
}

export const EWMA_LAMBDA = 0.94;
const MAX_PERSISTENCE = 0.998;
export const Z68 = 1; // ±1σ ≈ 68,3 %
export const Z95 = 1.96; // ±1,96σ ≈ 95 %

function meanSquare(r: number[]): number {
  let s = 0;
  for (const x of r) s += x * x;
  return r.length ? s / r.length : 0;
}

/** Varianz-Prognosen: Ergebnis[t] = σ²ₜ (Prognose für rₜ aus r₀..rₜ₋₁), Länge r.length + 1. */
export function varianceSeries(r: number[], m: Pick<VolModel, 'omega' | 'alpha' | 'beta' | 'initVar'>): number[] {
  const out = new Array<number>(r.length + 1);
  let v = m.initVar;
  out[0] = v;
  for (let t = 0; t < r.length; t++) {
    v = Math.max(m.omega + m.alpha * r[t] * r[t] + m.beta * v, 1e-20);
    out[t + 1] = v;
  }
  return out;
}

/** Mittlere negative Gauß-Log-Likelihood (ohne Konstante). */
export function negLogLik(r: number[], m: Pick<VolModel, 'omega' | 'alpha' | 'beta' | 'initVar'>): number {
  let v = m.initVar;
  let s = 0;
  for (let t = 0; t < r.length; t++) {
    s += Math.log(v) + (r[t] * r[t]) / v;
    v = Math.max(m.omega + m.alpha * r[t] * r[t] + m.beta * v, 1e-20);
  }
  return s / r.length;
}

export function ewmaModel(r: number[], lambda = EWMA_LAMBDA): VolModel {
  const initVar = Math.max(meanSquare(r.slice(0, Math.min(r.length, 50))), 1e-20);
  const m = { omega: 0, alpha: 1 - lambda, beta: lambda, initVar };
  return { method: 'EWMA', ...m, nll: negLogLik(r, m) };
}

/**
 * GARCH(1,1)-Fit: grobes Gitter über (α, β), danach Mustersuche mit
 * schrumpfender Schrittweite. Mit `start` wird nur lokal verfeinert (schneller
 * beim wiederholten Fitten im Walk-forward).
 */
export function fitGarch(r: number[], start?: { alpha: number; beta: number }): VolModel | null {
  const vbar = meanSquare(r);
  if (r.length < 50 || !(vbar > 0)) return null;
  const nll = (alpha: number, beta: number) =>
    negLogLik(r, { omega: (1 - alpha - beta) * vbar, alpha, beta, initVar: vbar });
  const valid = (a: number, b: number) => a >= 1e-4 && b >= 0 && a + b <= MAX_PERSISTENCE;

  let best = { alpha: 0.05, beta: 0.9, f: Infinity };
  if (start && valid(start.alpha, start.beta)) {
    best = { ...start, f: nll(start.alpha, start.beta) };
  } else {
    for (let a = 0.02; a <= 0.3001; a += 0.02) {
      for (let b = 0.5; b <= 0.9801; b += 0.02) {
        if (!valid(a, b)) continue;
        const f = nll(a, b);
        if (f < best.f) best = { alpha: a, beta: b, f };
      }
    }
  }
  for (let step = start ? 0.01 : 0.02; step >= 1e-4; step /= 2) {
    let improved = true;
    while (improved) {
      improved = false;
      for (const [da, db] of [[step, 0], [-step, 0], [0, step], [0, -step], [step, -step], [-step, step]]) {
        const a = best.alpha + da;
        const b = best.beta + db;
        if (!valid(a, b)) continue;
        const f = nll(a, b);
        if (f < best.f - 1e-12) {
          best = { alpha: a, beta: b, f };
          improved = true;
        }
      }
    }
  }
  if (!Number.isFinite(best.f)) return null;
  return {
    method: 'GARCH(1,1)',
    omega: (1 - best.alpha - best.beta) * vbar,
    alpha: best.alpha,
    beta: best.beta,
    initVar: vbar,
    nll: best.f,
  };
}

/** GARCH, falls es konvergiert und die Daten mindestens so gut erklärt wie EWMA – sonst EWMA. */
export function selectVolModel(r: number[], start?: { alpha: number; beta: number }): VolModel {
  const ewma = ewmaModel(r);
  const garch = fitGarch(r, start);
  if (!garch) return ewma;
  const atBoundary = garch.alpha + garch.beta >= MAX_PERSISTENCE - 1e-3;
  return !atBoundary && garch.nll <= ewma.nll ? garch : ewma;
}

/** σ der nächsten Log-Rendite (nach der letzten Beobachtung in r). */
export function forecastSigma(r: number[], m: VolModel): number {
  const v = varianceSeries(r, m);
  return Math.sqrt(v[v.length - 1]);
}

export function priceBand(refPrice: number, sigma: number, z: number): [number, number] {
  return [refPrice * Math.exp(-z * sigma), refPrice * Math.exp(z * sigma)];
}

export interface VolBacktest {
  n: number;
  /** Anteil der Schlusskurse innerhalb des ±1σ-Bandes (ideal ≈ 68 %) */
  coverage68: number;
  /** Anteil innerhalb ±1,96σ (ideal ≈ 95 %) */
  coverage95: number;
  /** Mittleres prognostiziertes σ im Testzeitraum */
  meanSigma: number;
  /** Tatsächliches RMS der Renditen im Testzeitraum */
  realizedSigma: number;
}

/**
 * Walk-forward-Kalibrierung: Parameter werden blockweise nur auf vergangenen
 * Renditen geschätzt; die Prognose σₜ nutzt nur r₀..rₜ₋₁.
 */
export function backtestVolatility(r: number[], folds = 10, initialFraction = 0.5): VolBacktest | null {
  const m = r.length;
  const start = Math.max(200, Math.floor(m * initialFraction));
  if (m - start < 20) return null;
  const foldSize = Math.ceil((m - start) / folds);
  let n = 0;
  let in68 = 0;
  let in95 = 0;
  let sigSum = 0;
  let sq = 0;
  let prev: { alpha: number; beta: number } | undefined;
  for (let s = start; s < m; s += foldSize) {
    const e = Math.min(m, s + foldSize);
    const model = selectVolModel(r.slice(0, s), prev);
    if (model.method === 'GARCH(1,1)') prev = { alpha: model.alpha, beta: model.beta };
    const v = varianceSeries(r.slice(0, e), model);
    for (let t = s; t < e; t++) {
      const sigma = Math.sqrt(v[t]);
      const z = Math.abs(r[t]) / sigma;
      if (z <= Z68) in68++;
      if (z <= Z95) in95++;
      sigSum += sigma;
      sq += r[t] * r[t];
      n++;
    }
  }
  return { n, coverage68: in68 / n, coverage95: in95 / n, meanSigma: sigSum / n, realizedSigma: Math.sqrt(sq / n) };
}

export type RegimeLevel = 'ruhig' | 'normal' | 'hoch';

export interface Regime {
  level: RegimeLevel;
  /** σ-Prognose / durchschnittliches σ der letzten 30 Tage */
  ratio: number;
  referenceSigma: number;
  /** Beschreibung der Referenzdaten */
  source: string;
}

export const REGIME_LOW = 0.75;
export const REGIME_HIGH = 1.33;

export function classifyRegime(sigma: number, referenceSigma: number, source: string): Regime | null {
  if (!(referenceSigma > 0) || !Number.isFinite(sigma)) return null;
  const ratio = sigma / referenceSigma;
  const level: RegimeLevel = ratio < REGIME_LOW ? 'ruhig' : ratio > REGIME_HIGH ? 'hoch' : 'normal';
  return { level, ratio, referenceSigma, source };
}

/** RMS der Log-Renditen, optional per √t auf einen anderen Zeitrahmen skaliert. */
export function rmsSigma(r: number[], scale = 1): number {
  return Math.sqrt(meanSquare(r)) * scale;
}
