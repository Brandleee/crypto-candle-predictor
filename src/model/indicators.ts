/**
 * Technische Indikatoren. Alle Funktionen liefern ein Array gleicher Länge wie
 * die Eingabe; Werte, die (noch) nicht berechenbar sind, sind NaN. Wert i hängt
 * ausschließlich von Eingaben 0..i ab (kein Look-ahead).
 */

export function sma(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/**
 * Exponentieller gleitender Durchschnitt, α = 2 / (n + 1), initialisiert mit dem
 * SMA der ersten n gültigen Werte. Führende NaN (z. B. beim MACD-Signal) werden übersprungen.
 */
export function ema(values: number[], period: number): number[] {
  const out = new Array<number>(values.length).fill(NaN);
  let start = 0;
  while (start < values.length && Number.isNaN(values[start])) start++;
  const seedIdx = start + period - 1;
  if (seedIdx >= values.length) return out;
  let sum = 0;
  for (let i = start; i <= seedIdx; i++) sum += values[i];
  let prev = sum / period;
  out[seedIdx] = prev;
  const k = 2 / (period + 1);
  for (let i = seedIdx + 1; i < values.length; i++) {
    prev = values[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

/** RSI nach Wilder (Glättung (n-1)/n), erster Wert bei Index n. */
export function rsi(closes: number[], period = 14): number[] {
  const out = new Array<number>(closes.length).fill(NaN);
  if (closes.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d > 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  const value = () => (avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss));
  out[period] = value();
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(d, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-d, 0)) / period;
    out[i] = value();
  }
  return out;
}

export interface Macd {
  macd: number[];
  signal: number[];
  histogram: number[];
}

export function macd(closes: number[], fast = 12, slow = 26, signalPeriod = 9): Macd {
  const emaFast = ema(closes, fast);
  const emaSlow = ema(closes, slow);
  const line = closes.map((_, i) => emaFast[i] - emaSlow[i]);
  const signal = ema(line, signalPeriod);
  const histogram = line.map((v, i) => v - signal[i]);
  return { macd: line, signal, histogram };
}

/** Logarithmische Renditen; Index 0 ist NaN. */
export function logReturns(closes: number[]): number[] {
  return closes.map((c, i) => (i === 0 ? NaN : Math.log(c / closes[i - 1])));
}
