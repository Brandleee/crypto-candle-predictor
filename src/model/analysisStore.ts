import type { Timeframe } from '../config';
import type { MarketStore } from '../data/marketStore';
import {
  addPrediction,
  addToTotals,
  loadLog,
  loadTotals,
  newlyResolved,
  predictionId,
  resolvePredictions,
  saveLog,
  saveTotals,
  type LoggedPrediction,
  type Totals,
} from '../data/predictionLog';
import type { Candle } from '../data/types';
import { analyze, type Analysis } from './predictor';

export const analysisKey = (symbol: string, interval: Timeframe) => `${symbol}|${interval}`;

export interface AnalysisState {
  /** Letzte Analyse pro Coin und Zeitrahmen, Schlüssel analysisKey(symbol, interval) */
  analyses: Record<string, Analysis | undefined>;
  /** Detailliste (die letzten MAX_ENTRIES Prognosen) */
  log: LoggedPrediction[];
  /** Unbegrenzte Zähler der ausgewerteten Prognosen */
  totals: Totals;
}

const SAVE_DELAY_MS = 2_000;

/**
 * Verbindet Marktdaten und Modell: Bei jeder abgeschlossenen Kerze – auf allen
 * Zeitrahmen – wird das Modell der betroffenen Coin neu trainiert, die neue
 * Prognose ins Live-Tracking übernommen und der Ausgang älterer Prognosen eingetragen.
 */
export class AnalysisStore {
  private state: AnalysisState;
  private listeners = new Set<() => void>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private unsubscribe: (() => void)[] = [];
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly byInterval: Map<Timeframe, MarketStore>;

  constructor(private readonly markets: MarketStore[]) {
    this.byInterval = new Map(markets.map((m) => [m.getState().interval, m]));
    const log = loadLog();
    const totals = loadTotals(log);
    saveTotals(totals); // Migration: Zähler einmalig aus der vorhandenen Liste anlegen
    this.state = { analyses: {}, log, totals };
  }

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getState = (): AnalysisState => this.state;

  start(): void {
    this.stop();
    this.unsubscribe = this.markets.map((m) =>
      m.onCandleClosed((symbol, interval, candles) => this.schedule(symbol, interval, candles)),
    );
    if (typeof window !== 'undefined') window.addEventListener('pagehide', this.flush);
  }

  stop(): void {
    for (const u of this.unsubscribe) u();
    this.unsubscribe = [];
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
    if (typeof window !== 'undefined') window.removeEventListener('pagehide', this.flush);
    this.flush();
  }

  resetLog(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.setState({ ...this.state, log: [], totals: {} });
    saveLog([]);
    saveTotals({});
  }

  /** Rechnet asynchron, damit die UI bei mehreren gleichzeitig schließenden Kerzen flüssig bleibt. */
  private schedule(symbol: string, interval: Timeframe, candles: Candle[]): void {
    const key = analysisKey(symbol, interval);
    const prev = this.timers.get(key);
    if (prev) clearTimeout(prev);
    const delay = this.timers.size * 15;
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        this.run(symbol, interval, candles);
      }, delay),
    );
  }

  private run(symbol: string, interval: Timeframe, candles: Candle[]): void {
    let log = resolvePredictions(this.state.log, symbol, interval, candles);
    let totals = this.state.totals;
    if (log !== this.state.log) totals = addToTotals(totals, newlyResolved(this.state.log, log));
    let analysis: Analysis | null = null;
    try {
      const ref = this.byInterval.get(interval)?.getState().coins[symbol]?.reference1h ?? null;
      analysis = analyze(symbol, interval, candles, ref);
    } catch (e) {
      console.error(`Analyse für ${symbol} fehlgeschlagen`, e);
    }
    if (analysis) {
      const { direction: d, volatility: v } = analysis;
      log = addPrediction(log, {
        id: predictionId(symbol, interval, analysis.targetOpenTime),
        symbol,
        interval,
        targetOpenTime: analysis.targetOpenTime,
        createdAt: Date.now(),
        probGreen: d.probGreen,
        predicted: d.probGreen >= 0.5 ? 'green' : 'red',
        refPrice: analysis.refPrice,
        band68: v.band68,
        band95: v.band95,
      });
    }
    if (log !== this.state.log) this.scheduleSave();
    this.setState({
      analyses: analysis ? { ...this.state.analyses, [analysisKey(symbol, interval)]: analysis } : this.state.analyses,
      log,
      totals,
    });
  }

  /** Speichert gebündelt (bei 42 Modellen pro Tageswechsel nicht 42-mal hintereinander). */
  private scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(this.flush, SAVE_DELAY_MS);
  }

  private flush = (): void => {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    saveLog(this.state.log);
    saveTotals(this.state.totals);
  };

  private setState(s: AnalysisState): void {
    this.state = s;
    for (const l of this.listeners) l();
  }
}
