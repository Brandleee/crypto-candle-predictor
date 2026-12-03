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
    storage?.setItem(STORAGE_KEY, JSON.stringify(trimLog(log)));
  } catch {
    /* Speicher voll oder deaktiviert – Tracking ist dann nur für die Sitzung aktiv */
  }
}

/** Fügt eine Prognose hinzu. Existiert für dieselbe Kerze schon eine, bleibt die erste erhalten. */
export function addPrediction(log: LoggedPrediction[], p: LoggedPrediction): LoggedPrediction[] {
  if (log.some((x) => x.id === p.id)) return log;
  return trimLog([...log, p]);
}

/**
 * Begrenzt die Detailliste auf `max` Einträge, indem die ältesten *ausgewerteten*
 * Einträge entfernt werden. Offene Prognosen (z. B. eine 1d-Kerze, die erst in
 * 24 h schließt) bleiben immer erhalten, sonst gingen sie der Auswertung verloren.
 */
export function trimLog(log: LoggedPrediction[], max = MAX_ENTRIES): LoggedPrediction[] {
  let excess = log.length - max;
  if (excess <= 0) return log;
  return log.filter((p) => {
    if (excess > 0 && p.outcome !== undefined) {
      excess--;
      return false;
    }
    return true;
  });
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

/** Zähler pro Coin und Zeitrahmen – unbegrenzt, unabhängig von der gekürzten Detailliste. */
export interface Counts {
  resolved: number;
  scored: number;
  hits: number;
  in68: number;
  in95: number;
  dojis: number;
}
/** Schlüssel: `${symbol}|${interval}` */
export type Totals = Record<string, Counts>;

export const TOTALS_KEY = 'ccp.tracking.totals.v1';
const totalsKey = (symbol: string, interval: string) => `${symbol}|${interval}`;
const emptyCounts = (): Counts => ({ resolved: 0, scored: 0, hits: 0, in68: 0, in95: 0, dojis: 0 });

/** Zählt ausgewertete Prognosen zu den Zählern hinzu (gibt ein neues Objekt zurück). */
export function addToTotals(totals: Totals, entries: LoggedPrediction[]): Totals {
  const out: Totals = { ...totals };
  for (const p of entries) {
    if (p.outcome === undefined) continue;
    const k = totalsKey(p.symbol, p.interval);
    const c = (out[k] = { ...(out[k] ?? emptyCounts()) });
    c.resolved++;
    if (p.in68) c.in68++;
    if (p.in95) c.in95++;
    if (p.outcome === 'doji') c.dojis++;
    else {
      c.scored++;
      if (p.hit) c.hits++;
    }
  }
  return out;
}

/** Prognosen, die in `before` offen waren und in `after` ausgewertet sind. */
export function newlyResolved(before: LoggedPrediction[], after: LoggedPrediction[]): LoggedPrediction[] {
  const pending = new Set(before.filter((p) => p.outcome === undefined).map((p) => p.id));
  return after.filter((p) => p.outcome !== undefined && pending.has(p.id));
}

/**
 * Lädt die Zähler. Fehlen sie (ältere Version der App), werden sie einmalig aus
 * den bereits ausgewerteten Einträgen der Detailliste aufgebaut.
 */
export function loadTotals(
  log: LoggedPrediction[],
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
): Totals {
  try {
    const raw = storage?.getItem(TOTALS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Totals;
    }
  } catch {
    /* defekt → neu aufbauen */
  }
  return addToTotals({}, log);
}

export function saveTotals(totals: Totals, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(TOTALS_KEY, JSON.stringify(totals));
  } catch {
    /* ignorieren */
  }
}

export interface StatsFilter {
  symbol?: string;
  interval?: string;
}

/** Statistik aus den unbegrenzten Zählern (ausgewertet) plus offenen Einträgen der Detailliste. */
export function computeStats(log: LoggedPrediction[], totals: Totals, filter: StatsFilter = {}): TrackingStats {
  const match = (symbol: string, interval: string) =>
    (filter.symbol === undefined || filter.symbol === symbol) && (filter.interval === undefined || filter.interval === interval);
  const s: TrackingStats = { total: 0, pending: 0, resolved: 0, scored: 0, hits: 0, hitRate: NaN, in68: 0, in95: 0, dojis: 0 };
  for (const [k, c] of Object.entries(totals)) {
    const [symbol, interval] = k.split('|');
    if (!match(symbol, interval)) continue;
    s.resolved += c.resolved;
    s.scored += c.scored;
    s.hits += c.hits;
    s.in68 += c.in68;
    s.in95 += c.in95;
    s.dojis += c.dojis;
  }
  for (const p of log) if (p.outcome === undefined && match(p.symbol, p.interval)) s.pending++;
  s.total = s.resolved + s.pending;
  s.hitRate = s.scored ? s.hits / s.scored : NaN;
  return s;
}
