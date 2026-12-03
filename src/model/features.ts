import type { Candle } from '../data/types';
import { ema, macd, rsi, sma } from './indicators';

export interface FeatureDef {
  key: string;
  label: string;
  description: string;
}

export const FEATURES: FeatureDef[] = [
  { key: 'ret1', label: 'Return 1', description: 'Log-Rendite der letzten Kerze' },
  { key: 'ret3', label: 'Return 3', description: 'Log-Rendite über die letzten 3 Kerzen' },
  { key: 'ret5', label: 'Return 5', description: 'Log-Rendite über die letzten 5 Kerzen' },
  { key: 'rsi', label: 'RSI(14)', description: '(RSI − 50) / 50' },
  { key: 'macd', label: 'MACD-Hist.', description: 'MACD-Histogramm (12/26/9) in % des Kurses' },
  { key: 'ema20', label: 'Abst. EMA20', description: 'Schlusskurs / EMA20 − 1' },
  { key: 'ema50', label: 'Abst. EMA50', description: 'Schlusskurs / EMA50 − 1' },
  { key: 'vol', label: 'Rel. Volumen', description: 'ln(Volumen / Ø Volumen der letzten 20 Kerzen)' },
  { key: 'body', label: 'Körper', description: '(Close − Open) / (High − Low), Vorzeichen = Farbe' },
  { key: 'upWick', label: 'Docht oben', description: 'Oberer Docht / Kerzenspanne' },
  { key: 'loWick', label: 'Docht unten', description: 'Unterer Docht / Kerzenspanne' },
];

/** Erster Index, ab dem alle Features definiert sind (EMA50 braucht 50 Kerzen). */
export const WARMUP = 49;

/**
 * Berechnet für jede Kerze i den Feature-Vektor aus den Kerzen 0..i.
 * Ergebnis[i] ist null, solange die Indikatoren noch nicht eingeschwungen sind.
 */
export function computeFeatures(candles: Candle[]): (number[] | null)[] {
  const n = candles.length;
  const close = candles.map((c) => c.close);
  const volume = candles.map((c) => c.volume);
  const rsi14 = rsi(close, 14);
  const { histogram } = macd(close);
  const ema20 = ema(close, 20);
  const ema50 = ema(close, 50);
  const volAvg = sma(volume, 20);

  const out: (number[] | null)[] = new Array(n).fill(null);
  for (let i = WARMUP; i < n; i++) {
    const c = candles[i];
    const range = c.high - c.low;
    const top = Math.max(c.open, c.close);
    const bottom = Math.min(c.open, c.close);
    const row = [
      Math.log(c.close / close[i - 1]),
      Math.log(c.close / close[i - 3]),
      Math.log(c.close / close[i - 5]),
      (rsi14[i] - 50) / 50,
      (histogram[i] / c.close) * 100,
      c.close / ema20[i] - 1,
      c.close / ema50[i] - 1,
      Math.log((volume[i] + 1e-12) / (volAvg[i] + 1e-12)),
      range > 0 ? (c.close - c.open) / range : 0,
      range > 0 ? (c.high - top) / range : 0,
      range > 0 ? (bottom - c.low) / range : 0,
    ];
    out[i] = row.every(Number.isFinite) ? row : null;
  }
  return out;
}

export interface Dataset {
  X: number[][];
  /** 1 = nächste Kerze grün, 0 = rot */
  y: number[];
  /** Kerzenindex, aus dem die Features stammen (Label = Kerze index + 1) */
  index: number[];
}

/**
 * Baut Trainingsbeispiele: Features von Kerze i → Farbe von Kerze i + 1.
 * Erwartet nur abgeschlossene Kerzen. Doji-Kerzen (Close = Open) haben keine
 * Farbe und werden als Label ausgelassen.
 */
export function buildDataset(candles: Candle[], features = computeFeatures(candles)): Dataset {
  const X: number[][] = [];
  const y: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < candles.length - 1; i++) {
    const f = features[i];
    const next = candles[i + 1];
    if (!f || next.close === next.open) continue;
    X.push(f);
    y.push(next.close > next.open ? 1 : 0);
    index.push(i);
  }
  return { X, y, index };
}
