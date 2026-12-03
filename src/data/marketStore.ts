import { COINS, HISTORY_LIMIT, MAX_CANDLES, TIMEFRAME_MS, type CoinConfig, type Timeframe } from '../config';
import { fetchKlines, fetchTickers } from './binanceRest';
import { BinanceStream, buildStreamNames } from './binanceSocket';
import { lastClosedOpenTime, mergeCandle, mergeCandles } from './candles';
import type { Candle, ConnectionStatus, Ticker24h } from './types';

export interface CoinState {
  symbol: string;
  candles: Candle[];
  ticker: Ticker24h | null;
  /**
   * 1h-Kerzen der letzten 30 Tage als Referenz für das Volatilitäts-Regime –
   * nur bei Zeitrahmen < 1h geladen, deren eigene 1000 Kerzen keine 30 Tage abdecken.
   */
  reference1h: Candle[] | null;
  loading: boolean;
  error: string | null;
}

export interface MarketState {
  interval: Timeframe;
  status: ConnectionStatus;
  coins: Record<string, CoinState>;
}

/** Wird aufgerufen, wenn für eine Coin eine neue Kerze abgeschlossen wurde (oder die Historie geladen ist). */
export type ClosedCandleListener = (symbol: string, interval: Timeframe, candles: Candle[]) => void;

const NOTIFY_INTERVAL_MS = 150;
const REFERENCE_LIMIT = 720; // 30 Tage × 24 h
const needsReference = (interval: Timeframe) => TIMEFRAME_MS[interval] < TIMEFRAME_MS['1h'];

/**
 * Zentraler Zustand für Kurse und Kerzen. Lädt die Historie per REST, hält sie
 * über einen kombinierten WebSocket-Stream aktuell und lädt nach einem
 * Reconnect fehlende Kerzen nach. React liest den Zustand über
 * useSyncExternalStore (siehe useMarket.ts).
 */
export class MarketStore {
  private state: MarketState;
  private listeners = new Set<() => void>();
  private closedListeners = new Set<ClosedCandleListener>();
  private statusListeners = new Set<(status: ConnectionStatus) => void>();
  private stream: BinanceStream | null = null;
  private abort: AbortController | null = null;
  /** Live-Updates, die eintreffen, bevor die Historie geladen ist. */
  private pending: Record<string, Candle[]> = {};
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;
  private lastNotify = 0;

  constructor(
    private readonly coins: CoinConfig[] = COINS,
    interval: Timeframe,
  ) {
    this.state = {
      interval,
      status: { state: 'idle', host: null, attempt: 0, nextRetryAt: null, lastMessageAt: null },
      coins: Object.fromEntries(coins.map((c) => [c.symbol, emptyCoin(c.symbol, null)])),
    };
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): MarketState => this.state;

  onCandleClosed(listener: ClosedCandleListener): () => void {
    this.closedListeners.add(listener);
    return () => this.closedListeners.delete(listener);
  }

  /** Nur Verbindungsstatus-Änderungen (ohne die vielen Kurs-Updates). */
  onStatus(listener: (status: ConnectionStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  /** Startet Historie + Stream; das Promise ist erfüllt, sobald die Historie geladen ist. */
  start(): Promise<void> {
    return this.load(this.state.interval);
  }

  stop(): void {
    this.abort?.abort();
    this.stream?.stop();
    this.stream = null;
  }

  setInterval(interval: Timeframe): void {
    if (interval === this.state.interval && this.stream) return;
    void this.load(interval);
  }

  /** Für Debugging/Tests im Browser: Verbindungsabbruch simulieren. */
  simulateDrop(): void {
    this.stream?.simulateDrop();
  }

  private async load(interval: Timeframe): Promise<void> {
    this.stop();
    const abort = new AbortController();
    this.abort = abort;
    this.pending = {};
    const symbols = this.coins.map((c) => c.symbol);

    this.state = {
      ...this.state,
      interval,
      coins: Object.fromEntries(
        symbols.map((s) => [s, emptyCoin(s, this.state.coins[s]?.ticker ?? null)]),
      ),
    };
    this.notify(true);

    // Stream sofort starten; Kline-Updates werden gepuffert, bis die Historie da ist.
    this.stream = new BinanceStream(buildStreamNames(symbols, interval), {
      onKline: (s, c) => this.handleKline(s, c),
      onTicker: (s, t) => this.patchCoin(s, { ticker: t }),
      onStatus: (status) => {
        this.state = { ...this.state, status };
        this.notify(true);
        for (const l of this.statusListeners) l(status);
      },
      onReconnected: () => void this.backfill(),
    });
    this.stream.start();

    fetchTickers(symbols, abort.signal)
      .then((tickers) => {
        if (abort.signal.aborted) return;
        for (const s of symbols) {
          // Live-Ticker aus dem Stream nicht mit älteren REST-Daten überschreiben
          if (tickers[s] && !this.state.coins[s].ticker) this.patchCoin(s, { ticker: tickers[s] });
        }
      })
      .catch(() => {
        /* Ticker kommen ohnehin über den Stream */
      });

    await Promise.all(
      symbols.map(async (s) => {
        try {
          const [history, reference1h] = await Promise.all([
            fetchKlines(s, interval, HISTORY_LIMIT, abort.signal),
            needsReference(interval)
              ? fetchKlines(s, '1h', REFERENCE_LIMIT, abort.signal).catch(() => null)
              : Promise.resolve(null),
          ]);
          if (abort.signal.aborted) return;
          let candles = history;
          for (const c of this.pending[s] ?? []) candles = mergeCandle(candles, c, MAX_CANDLES);
          delete this.pending[s];
          this.patchCoin(s, { candles, reference1h, loading: false, error: null });
          this.emitClosed(s);
        } catch (e) {
          if (abort.signal.aborted) return;
          this.patchCoin(s, { loading: false, error: errorText(e) });
        }
      }),
    );
  }

  private handleKline(symbol: string, candle: Candle): void {
    const coin = this.state.coins[symbol];
    if (!coin) return;
    if (coin.loading) {
      (this.pending[symbol] ??= []).push(candle);
      return;
    }
    const before = lastClosedOpenTime(coin.candles);
    const candles = mergeCandle(coin.candles, candle, MAX_CANDLES);
    this.patchCoin(symbol, { candles });
    if (lastClosedOpenTime(candles) !== before) this.emitClosed(symbol);
  }

  /** Nach einem Reconnect die letzten Kerzen nachladen, um Lücken zu schließen. */
  private async backfill(): Promise<void> {
    const interval = this.state.interval;
    const signal = this.abort?.signal;
    await Promise.all(
      this.coins.map(async ({ symbol }) => {
        try {
          const recent = await fetchKlines(symbol, interval, 100, signal);
          if (signal?.aborted || interval !== this.state.interval) return;
          const coin = this.state.coins[symbol];
          if (coin.loading) return;
          const before = lastClosedOpenTime(coin.candles);
          const candles = mergeCandles(coin.candles, recent, MAX_CANDLES);
          this.patchCoin(symbol, { candles, error: null });
          if (lastClosedOpenTime(candles) !== before) this.emitClosed(symbol);
        } catch {
          /* nächster Reconnect versucht es erneut */
        }
      }),
    );
  }

  private emitClosed(symbol: string): void {
    const candles = this.state.coins[symbol].candles;
    for (const l of this.closedListeners) l(symbol, this.state.interval, candles);
  }

  private patchCoin(symbol: string, patch: Partial<CoinState>): void {
    const coin = this.state.coins[symbol];
    if (!coin) return;
    this.state = { ...this.state, coins: { ...this.state.coins, [symbol]: { ...coin, ...patch } } };
    this.notify();
  }

  /** Benachrichtigt React gedrosselt (max. alle 150 ms), Statuswechsel sofort. */
  private notify(immediate = false): void {
    const now = Date.now();
    if (immediate || now - this.lastNotify >= NOTIFY_INTERVAL_MS) {
      if (this.notifyTimer) clearTimeout(this.notifyTimer);
      this.notifyTimer = null;
      this.lastNotify = now;
      for (const l of this.listeners) l();
      return;
    }
    if (this.notifyTimer) return;
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      this.lastNotify = Date.now();
      for (const l of this.listeners) l();
    }, NOTIFY_INTERVAL_MS - (now - this.lastNotify));
  }
}

function emptyCoin(symbol: string, ticker: Ticker24h | null): CoinState {
  return { symbol, candles: [], ticker, reference1h: null, loading: true, error: null };
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
