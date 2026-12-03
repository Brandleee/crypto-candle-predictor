import type { Timeframe } from '../config';
import type { Candle } from './types';

export type CandleColor = 'green' | 'red';

export interface LoggedPrediction {
  id: string;
  symbol: string;
  interval: Timeframe;
  /** openTime der prognostizierten Kerze */
  targetOpenTime: number;
  createdAt: number;
  probGreen: number;
  predicted: CandleColor;
  /** Schlusskurs der Vorkerze (Bezug der Bänder) */
  refPrice: number;
  band68: [number, number];
  band95: [number, number];
  /** Ausgang, sobald die Kerze geschlossen ist */
  outcome?: CandleColor | 'doji';
  close?: number;
  hit?: boolean;
  in68?: boolean;
  in95?: boolean;
  resolvedAt?: number;
}

export const STORAGE_KEY = 'ccp.predictions.v1';
export const MAX_ENTRIES = 5000;

export const predictionId = (symbol: string, interval: Timeframe, targetOpenTime: number) =>
  `${symbol}|${interval}|${targetOpenTime}`;

export function loadLog(storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): LoggedPrediction[] {
  try {
    const raw = storage?.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLog(log: LoggedPrediction[], storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(log.slice(-MAX_ENTRIES)));
  } catch {
    /* Speicher voll oder deaktiviert – Tracking ist dann nur für die Sitzung aktiv */
  }
}

/** Fügt eine Prognose hinzu. Existiert für dieselbe Kerze schon eine, bleibt die erste erhalten. */
export function addPrediction(log: LoggedPrediction[], p: LoggedPrediction): LoggedPrediction[] {
  if (log.some((x) => x.id === p.id)) return log;
  const out = [...log, p];
  return out.length > MAX_ENTRIES ? out.slice(out.length - MAX_ENTRIES) : out;
}

/** Trägt für offene Prognosen den tatsächlichen Ausgang ein, sobald die Zielkerze abgeschlossen ist. */
export function resolvePredictions(
  log: LoggedPrediction[],
  symbol: string,
  interval: Timeframe,
  candles: Candle[],
  now = Date.now(),
): LoggedPrediction[] {
  const open = log.filter((p) => p.outcome === undefined && p.symbol === symbol && p.interval === interval);
  if (open.length === 0) return log;
  const byTime = new Map<number, Candle>();
  for (const c of candles) if (c.closed) byTime.set(c.openTime, c);
  let changed = false;
  const out = log.map((p) => {
    if (p.outcome !== undefined || p.symbol !== symbol || p.interval !== interval) return p;
    const c = byTime.get(p.targetOpenTime);
    if (!c) return p;
    changed = true;
    const outcome: LoggedPrediction['outcome'] = c.close > c.open ? 'green' : c.close < c.open ? 'red' : 'doji';
    return {
      ...p,
      outcome,
      close: c.close,
      hit: outcome === 'doji' ? undefined : outcome === p.predicted,
      in68: c.close >= p.band68[0] && c.close <= p.band68[1],
      in95: c.close >= p.band95[0] && c.close <= p.band95[1],
      resolvedAt: now,
    };
  });
  return changed ? out : log;
}

export interface TrackingStats {
  total: number;
  pending: number;
  resolved: number;
  /** ohne Dojis */
  scored: number;
  hits: number;
  hitRate: number;
  in68: number;
  in95: number;
  dojis: number;
}

export function computeStats(log: LoggedPrediction[], filter: (p: LoggedPrediction) => boolean = () => true): TrackingStats {
  const s: TrackingStats = { total: 0, pending: 0, resolved: 0, scored: 0, hits: 0, hitRate: NaN, in68: 0, in95: 0, dojis: 0 };
  for (const p of log) {
    if (!filter(p)) continue;
    s.total++;
    if (p.outcome === undefined) {
      s.pending++;
      continue;
    }
    s.resolved++;
    if (p.in68) s.in68++;
    if (p.in95) s.in95++;
    if (p.outcome === 'doji') {
      s.dojis++;
      continue;
    }
    s.scored++;
    if (p.hit) s.hits++;
  }
  s.hitRate = s.scored ? s.hits / s.scored : NaN;
  return s;
}
