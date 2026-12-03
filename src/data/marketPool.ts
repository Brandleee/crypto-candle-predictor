import { COINS, TIMEFRAMES, type CoinConfig, type Timeframe } from '../config';
import { MarketStore, type MarketState } from './marketStore';

export interface BackgroundStatus {
  /** Hintergrund-Zeitrahmen mit offener Live-Verbindung */
  open: number;
  total: number;
}

export interface PoolState extends MarketState {
  background: BackgroundStatus;
}

/**
 * Hält für JEDEN Zeitrahmen einen eigenen MarketStore (Historie + Live-Stream),
 * damit Prognosen auf allen Zeitrahmen gleichzeitig entstehen und ausgewertet
 * werden. Die UI sieht nur den ausgewählten Zeitrahmen; ein Wechsel ist sofort
 * da, weil die Daten bereits geladen sind.
 */
export class MarketPool {
  readonly stores: Record<Timeframe, MarketStore>;
  private selected: Timeframe;
  private snapshot: PoolState;
  private listeners = new Set<() => void>();
  private cleanup: (() => void)[] = [];
  private generation = 0;

  constructor(selected: Timeframe, coins: CoinConfig[] = COINS) {
    this.selected = selected;
    this.stores = Object.fromEntries(TIMEFRAMES.map((tf) => [tf, new MarketStore(coins, tf)])) as Record<Timeframe, MarketStore>;
    this.snapshot = this.buildSnapshot();
  }

  all(): MarketStore[] {
    return TIMEFRAMES.map((tf) => this.stores[tf]);
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): PoolState => this.snapshot;

  async start(): Promise<void> {
    this.stop();
    const gen = ++this.generation;
    for (const tf of TIMEFRAMES) {
      const store = this.stores[tf];
      // Kurs-Updates nur vom ausgewählten Zeitrahmen an React weitergeben
      this.cleanup.push(store.subscribe(() => tf === this.selected && this.refresh()));
      this.cleanup.push(store.onStatus(() => this.refresh()));
    }
    // Den angezeigten Zeitrahmen zuerst laden, die übrigen danach
    const first = this.selected;
    try {
      await this.stores[first].start();
    } catch {
      /* Fehler werden pro Coin im Store angezeigt */
    }
    if (gen !== this.generation) return;
    for (const tf of TIMEFRAMES) if (tf !== first) void this.stores[tf].start();
  }

  stop(): void {
    this.generation++;
    for (const c of this.cleanup) c();
    this.cleanup = [];
    for (const s of this.all()) s.stop();
  }

  select(tf: Timeframe): void {
    if (tf === this.selected) return;
    this.selected = tf;
    this.refresh();
  }

  /** Für Debugging/Tests: Verbindungsabbruch des angezeigten Zeitrahmens simulieren. */
  simulateDrop(): void {
    this.stores[this.selected].simulateDrop();
  }

  private buildSnapshot(): PoolState {
    const others = TIMEFRAMES.filter((tf) => tf !== this.selected);
    return {
      ...this.stores[this.selected].getState(),
      background: {
        open: others.filter((tf) => this.stores[tf].getState().status.state === 'open').length,
        total: others.length,
      },
    };
  }

  private refresh(): void {
    const next = this.buildSnapshot();
    const prev = this.snapshot;
    const same =
      prev.coins === next.coins &&
      prev.status === next.status &&
      prev.interval === next.interval &&
      prev.background.open === next.background.open;
    if (same) return;
    this.snapshot = next;
    for (const l of this.listeners) l();
  }
}
