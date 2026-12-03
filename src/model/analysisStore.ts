import type { Timeframe } from '../config';
import type { MarketStore } from '../data/marketStore';
import {
  addPrediction,
  loadLog,
  predictionId,
  resolvePredictions,
  saveLog,
  type LoggedPrediction,
} from '../data/predictionLog';
import type { Candle } from '../data/types';
import { analyze, type Analysis } from './predictor';

export interface AnalysisState {
  /** Letzte Analyse pro Symbol (für den aktuellen Zeitrahmen) */
  analyses: Record<string, Analysis | undefined>;
  log: LoggedPrediction[];
}

/**
 * Verbindet Marktdaten und Modell: Bei jeder abgeschlossenen Kerze wird das
 * Modell der betroffenen Coin neu trainiert, die neue Prognose ins Live-Tracking
 * übernommen und der Ausgang älterer Prognosen eingetragen.
 */
export class AnalysisStore {
  private state: AnalysisState = { analyses: {}, log: loadLog() };
  private listeners = new Set<() => void>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private unsubscribe: (() => void) | null = null;
  private interval: Timeframe | null = null;

  constructor(private readonly market: MarketStore) {}

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  getState = (): AnalysisState => this.state;

  start(): void {
    this.unsubscribe?.();
    this.unsubscribe = this.market.onCandleClosed((symbol, interval, candles) => this.schedule(symbol, interval, candles));
  }

  stop(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const t of this.timers.values()) clearTimeout(t);
    this.timers.clear();
  }

  resetLog(): void {
    this.setState({ ...this.state, log: [] });
    saveLog([]);
  }

  /** Rechnet asynchron, damit die UI bei mehreren gleichzeitig schließenden Kerzen flüssig bleibt. */
  private schedule(symbol: string, interval: Timeframe, candles: Candle[]): void {
    if (interval !== this.interval) {
      this.interval = interval;
      this.setState({ ...this.state, analyses: {} });
    }
    const prev = this.timers.get(symbol);
    if (prev) clearTimeout(prev);
    const delay = this.timers.size * 15;
    this.timers.set(
      symbol,
      setTimeout(() => {
        this.timers.delete(symbol);
        this.run(symbol, interval, candles);
      }, delay),
    );
  }

  private run(symbol: string, interval: Timeframe, candles: Candle[]): void {
    if (interval !== this.market.getState().interval) return;
    let log = resolvePredictions(this.state.log, symbol, interval, candles);
    let analysis: Analysis | null = null;
    try {
      analysis = analyze(symbol, interval, candles, this.market.getState().coins[symbol]?.reference1h ?? null);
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
    if (log !== this.state.log) saveLog(log);
    this.setState({
      analyses: analysis ? { ...this.state.analyses, [symbol]: analysis } : this.state.analyses,
      log,
    });
  }

  private setState(s: AnalysisState): void {
    this.state = s;
    for (const l of this.listeners) l();
  }
}
