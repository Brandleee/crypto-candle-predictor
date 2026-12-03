import type { Dataset } from './features';
import { fitLogistic, predictProba, type FitOptions } from './logistic';

export interface WalkForwardOptions extends FitOptions {
  /** Anteil der Beispiele, die nur zum ersten Training dienen (Standard 50 %). */
  initialTrainFraction?: number;
  minTrain?: number;
  /** Anzahl der Out-of-Sample-Blöcke */
  folds?: number;
}

export interface OosPrediction {
  /** Index im Dataset */
  sample: number;
  probGreen: number;
  actual: number;
  /** Baseline-Tipp: häufigere Farbe im jeweiligen Trainingsfenster */
  baseline: number;
}

export interface BacktestResult {
  n: number;
  accuracy: number;
  baselineAccuracy: number;
  /** Anteil grüner Kerzen im Out-of-Sample-Zeitraum */
  greenShare: number;
  /** Mittlerer Log-Loss des Modells (kleiner = besser kalibriert) */
  logLoss: number;
  predictions: OosPrediction[];
}

/**
 * Walk-forward mit wachsendem Fenster: Für jeden Block wird nur auf Beispielen
 * trainiert, deren Label-Kerze *vor* der ersten Feature-Kerze des Blocks liegt.
 * Da Dataset-Beispiele zeitlich sortiert sind und Beispiel j die Kerze
 * index[j] + 1 als Label hat, gilt das für alle Beispiele mit kleinerem Index.
 */
export function walkForward(data: Dataset, opts: WalkForwardOptions = {}): BacktestResult | null {
  const n = data.X.length;
  const { initialTrainFraction = 0.5, minTrain = 150, folds = 20 } = opts;
  const start = Math.max(minTrain, Math.floor(n * initialTrainFraction));
  if (n - start < 20) return null;
  const foldSize = Math.max(5, Math.ceil((n - start) / folds));

  const predictions: OosPrediction[] = [];
  for (let s = start; s < n; s += foldSize) {
    const e = Math.min(n, s + foldSize);
    // Nur Trainingsbeispiele, deren Label-Kerze vor der Feature-Kerze von Beispiel s liegt
    const firstFeatureCandle = data.index[s];
    let trainEnd = s;
    while (trainEnd > 0 && data.index[trainEnd - 1] + 1 > firstFeatureCandle) trainEnd--;
    const Xtr = data.X.slice(0, trainEnd);
    const ytr = data.y.slice(0, trainEnd);
    const model = fitLogistic(Xtr, ytr, opts);
    const greens = ytr.reduce((a, b) => a + b, 0);
    const baseline = greens * 2 >= ytr.length ? 1 : 0;
    for (let i = s; i < e; i++) {
      predictions.push({ sample: i, probGreen: predictProba(model, data.X[i]), actual: data.y[i], baseline });
    }
  }
  return summarize(predictions);
}

export function summarize(predictions: OosPrediction[]): BacktestResult {
  const n = predictions.length;
  let hits = 0;
  let baseHits = 0;
  let greens = 0;
  let ll = 0;
  for (const p of predictions) {
    const pred = p.probGreen >= 0.5 ? 1 : 0;
    if (pred === p.actual) hits++;
    if (p.baseline === p.actual) baseHits++;
    greens += p.actual;
    const q = Math.min(1 - 1e-9, Math.max(1e-9, p.probGreen));
    ll -= p.actual ? Math.log(q) : Math.log(1 - q);
  }
  return {
    n,
    accuracy: n ? hits / n : NaN,
    baselineAccuracy: n ? baseHits / n : NaN,
    greenShare: n ? greens / n : NaN,
    logLoss: n ? ll / n : NaN,
    predictions,
  };
}
