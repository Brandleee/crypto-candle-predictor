import { TIMEFRAME_MS, type Timeframe } from '../config';
import { closedCandles } from '../data/candles';
import type { Candle } from '../data/types';
import { FEATURES, buildDataset, computeFeatures } from './features';
import { logReturns } from './indicators';
import { contributions, fitLogistic, predictProba } from './logistic';
import { walkForward } from './walkForward';
import {
  Z68,
  Z95,
  backtestVolatility,
  classifyRegime,
  forecastSigma,
  priceBand,
  rmsSigma,
  selectVolModel,
  type Regime,
  type VolBacktest,
  type VolModel,
} from './volatility';

export interface FeatureContribution {
  key: string;
  label: string;
  value: number;
  contribution: number;
}

export interface DirectionForecast {
  probGreen: number;
  contributions: FeatureContribution[];
  trainedOn: number;
  backtest: {
    n: number;
    accuracy: number;
    baselineAccuracy: number;
    greenShare: number;
    logLoss: number;
  } | null;
}

export interface VolatilityForecast {
  model: VolModel;
  /** σ der Log-Rendite der nächsten Kerze */
  sigma: number;
  band68: [number, number];
  band95: [number, number];
  backtest: VolBacktest | null;
  regime: Regime | null;
}

export interface Analysis {
  symbol: string;
  interval: Timeframe;
  /** openTime der letzten abgeschlossenen Kerze (Datenbasis) */
  basedOnOpenTime: number;
  /** openTime der prognostizierten Kerze */
  targetOpenTime: number;
  /** Schlusskurs der letzten abgeschlossenen Kerze = Bezugspunkt der Bänder */
  refPrice: number;
  direction: DirectionForecast;
  volatility: VolatilityForecast;
  computeMs: number;
}

export const MIN_CANDLES = 300;
const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

/**
 * Trainiert die Modelle auf allen abgeschlossenen Kerzen und prognostiziert die
 * Kerze, die direkt auf die letzte abgeschlossene folgt.
 * `reference1h` (abgeschlossene 1h-Kerzen der letzten 30 Tage) dient als
 * Referenz für das Volatilitäts-Regime bei Zeitrahmen, deren eigene Historie
 * keine 30 Tage abdeckt.
 */
export function analyze(
  symbol: string,
  interval: Timeframe,
  candles: Candle[],
  reference1h: Candle[] | null = null,
): Analysis | null {
  const t0 = performance.now();
  const closed = closedCandles(candles);
  if (closed.length < MIN_CANDLES) return null;
  const last = closed[closed.length - 1];

  // --- Richtung (logistische Regression) ---
  const features = computeFeatures(closed);
  const data = buildDataset(closed, features);
  const bt = walkForward(data);
  const model = fitLogistic(data.X, data.y);
  const xNow = features[closed.length - 1];
  if (!xNow) return null;
  const contrib = contributions(model, xNow);
  const direction: DirectionForecast = {
    probGreen: predictProba(model, xNow),
    trainedOn: data.X.length,
    contributions: FEATURES.map((f, j) => ({ key: f.key, label: f.label, value: xNow[j], contribution: contrib[j] })),
    backtest: bt && {
      n: bt.n,
      accuracy: bt.accuracy,
      baselineAccuracy: bt.baselineAccuracy,
      greenShare: bt.greenShare,
      logLoss: bt.logLoss,
    },
  };

  // --- Volatilität (GARCH(1,1) / EWMA) ---
  const r = logReturns(closed.map((c) => c.close)).slice(1);
  const volModel = selectVolModel(r);
  const sigma = forecastSigma(r, volModel);
  const volatility: VolatilityForecast = {
    model: volModel,
    sigma,
    band68: priceBand(last.close, sigma, Z68),
    band95: priceBand(last.close, sigma, Z95),
    backtest: backtestVolatility(r),
    regime: regimeFor(sigma, interval, closed, reference1h),
  };

  return {
    symbol,
    interval,
    basedOnOpenTime: last.openTime,
    targetOpenTime: last.openTime + TIMEFRAME_MS[interval],
    refPrice: last.close,
    direction,
    volatility,
    computeMs: performance.now() - t0,
  };
}

/** Vergleicht die σ-Prognose mit dem durchschnittlichen σ der letzten 30 Tage. */
export function regimeFor(sigma: number, interval: Timeframe, closed: Candle[], reference1h: Candle[] | null): Regime | null {
  const tf = TIMEFRAME_MS[interval];
  const lastClose = closed[closed.length - 1].closeTime;
  const windowStart = lastClose - 30 * DAY_MS;
  if (closed[0].openTime <= windowStart) {
    const recent = closed.filter((c) => c.openTime >= windowStart);
    const r = logReturns(recent.map((c) => c.close)).slice(1);
    return classifyRegime(sigma, rmsSigma(r), `Ø 30 Tage (${interval}-Kerzen)`);
  }
  if (reference1h && reference1h.length > 48) {
    const ref = reference1h.filter((c) => c.closed && c.openTime >= reference1h[reference1h.length - 1].closeTime - 30 * DAY_MS);
    const r = logReturns(ref.map((c) => c.close)).slice(1);
    return classifyRegime(sigma, rmsSigma(r, Math.sqrt(tf / HOUR_MS)), 'Ø 30 Tage (1h-Kerzen, √t-skaliert)');
  }
  return null;
}
