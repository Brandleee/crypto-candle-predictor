import { WS_HOSTS, type Timeframe } from '../config';
import type { Candle, ConnectionStatus, Ticker24h } from './types';

export interface StreamHandlers {
  onKline(symbol: string, candle: Candle): void;
  onTicker(symbol: string, ticker: Ticker24h): void;
  onStatus(status: ConnectionStatus): void;
  /** Wird nach einem erfolgreichen *Wieder*-Verbinden aufgerufen (Lücken nachladen). */
  onReconnected?(): void;
}

export interface StreamOptions {
  hosts?: string[];
  /** Ohne Nachricht nach dieser Zeit gilt die Verbindung als tot. */
  watchdogMs?: number;
  maxBackoffMs?: number;
  /** Für Tests austauschbar */
  WebSocketImpl?: typeof WebSocket;
}

interface RawKlineEvent {
  e: 'kline';
  s: string;
  k: { t: number; T: number; o: string; h: string; l: string; c: string; v: string; x: boolean };
}
interface RawMiniTicker {
  e: '24hrMiniTicker';
  s: string;
  c: string;
  o: string;
  h: string;
  l: string;
  q: string;
}

export function buildStreamNames(symbols: string[], interval: Timeframe): string[] {
  return symbols.flatMap((s) => {
    const l = s.toLowerCase();
    return [`${l}@kline_${interval}`, `${l}@miniTicker`];
  });
}

export function parseStreamKline(k: RawKlineEvent['k']): Candle {
  return {
    openTime: k.t,
    closeTime: k.T,
    open: Number(k.o),
    high: Number(k.h),
    low: Number(k.l),
    close: Number(k.c),
    volume: Number(k.v),
    closed: k.x,
  };
}

export function parseMiniTicker(t: RawMiniTicker): Ticker24h {
  const last = Number(t.c);
  const open = Number(t.o);
  return {
    lastPrice: last,
    openPrice: open,
    changePercent: open > 0 ? ((last - open) / open) * 100 : 0,
    high: Number(t.h),
    low: Number(t.l),
    quoteVolume: Number(t.q),
  };
}

/** Zuletzt funktionierender Host (pro Host-Liste), damit neue Streams dort beginnen. */
const preferredHost = new Map<string, number>();

/**
 * Eine kombinierte Binance-Stream-Verbindung (/stream?streams=a/b/c) mit
 * automatischem Reconnect, exponentiellem Backoff, Host-Fallback und Watchdog.
 */
export class BinanceStream {
  private ws: WebSocket | null = null;
  private hostIdx = 0;
  private attempt = 0;
  private opened = false;
  private everOpened = false;
  private stopped = true;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private watchdogTimer: ReturnType<typeof setInterval> | null = null;
  private status: ConnectionStatus = {
    state: 'idle',
    host: null,
    attempt: 0,
    nextRetryAt: null,
    lastMessageAt: null,
  };

  private readonly hosts: string[];
  private readonly watchdogMs: number;
  private readonly maxBackoffMs: number;
  private readonly WS: typeof WebSocket;

  constructor(
    private readonly streams: string[],
    private readonly handlers: StreamHandlers,
    opts: StreamOptions = {},
  ) {
    this.hosts = opts.hosts ?? WS_HOSTS;
    this.watchdogMs = opts.watchdogMs ?? 20_000;
    this.maxBackoffMs = opts.maxBackoffMs ?? 30_000;
    this.WS = opts.WebSocketImpl ?? WebSocket;
    this.hostIdx = preferredHost.get(this.hosts.join()) ?? 0;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.handleOnline);
      window.addEventListener('offline', this.handleOffline);
    }
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.handleOnline);
      window.removeEventListener('offline', this.handleOffline);
    }
    this.clearTimers();
    this.detachAndClose();
    this.setStatus({ state: 'idle', nextRetryAt: null });
  }

  private connect(): void {
    if (this.stopped) return;
    this.clearTimers();
    this.detachAndClose();
    const host = this.hosts[this.hostIdx];
    this.opened = false;
    this.setStatus({
      state: this.everOpened ? 'reconnecting' : 'connecting',
      host,
      attempt: this.attempt,
      nextRetryAt: null,
    });

    let ws: WebSocket;
    try {
      ws = new this.WS(`${host}/stream?streams=${this.streams.join('/')}`);
    } catch {
      this.handleDisconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      this.opened = true;
      const wasReconnect = this.everOpened;
      this.everOpened = true;
      this.attempt = 0;
      preferredHost.set(this.hosts.join(), this.hostIdx);
      this.setStatus({ state: 'open', host, attempt: 0, nextRetryAt: null, lastMessageAt: Date.now() });
      this.watchdogTimer = setInterval(this.checkWatchdog, Math.min(5_000, this.watchdogMs / 2));
      if (wasReconnect) this.handlers.onReconnected?.();
    };
    ws.onmessage = (ev: MessageEvent) => this.handleMessage(ev.data);
    ws.onclose = () => this.handleDisconnect();
    ws.onerror = () => {
      /* onclose folgt immer */
    };
  }

  private handleMessage(data: unknown): void {
    this.status.lastMessageAt = Date.now();
    let msg: { stream?: string; data?: RawKlineEvent | RawMiniTicker };
    try {
      msg = JSON.parse(String(data));
    } catch {
      return;
    }
    const d = msg.data;
    if (!d) return;
    if (d.e === 'kline') this.handlers.onKline(d.s, parseStreamKline(d.k));
    else if (d.e === '24hrMiniTicker') this.handlers.onTicker(d.s, parseMiniTicker(d));
  }

  private handleDisconnect = (): void => {
    this.clearTimers();
    this.detachAndClose();
    if (this.stopped) return;
    // Kam die Verbindung gar nicht erst zustande, sofort den nächsten Host probieren.
    const neverOpened = !this.opened;
    if (neverOpened) this.hostIdx = (this.hostIdx + 1) % this.hosts.length;
    this.attempt++;
    const quickHostSwitch = neverOpened && this.attempt < this.hosts.length;
    const backoff = Math.min(this.maxBackoffMs, 1000 * 2 ** Math.max(0, this.attempt - this.hosts.length));
    const delay = quickHostSwitch ? 250 : backoff + Math.random() * 500;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    this.setStatus({
      state: offline ? 'offline' : this.everOpened ? 'reconnecting' : 'connecting',
      attempt: this.attempt,
      nextRetryAt: Date.now() + delay,
    });
    this.retryTimer = setTimeout(() => this.connect(), delay);
  };

  private checkWatchdog = (): void => {
    const last = this.status.lastMessageAt ?? 0;
    if (Date.now() - last > this.watchdogMs) this.handleDisconnect();
  };

  private handleOnline = (): void => {
    if (this.status.state !== 'open') {
      this.attempt = 0;
      this.connect();
    }
  };

  private handleOffline = (): void => {
    this.setStatus({ state: 'offline' });
  };

  private detachAndClose(): void {
    const ws = this.ws;
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null;
    try {
      ws.close();
    } catch {
      /* ignore */
    }
    this.ws = null;
  }

  private clearTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.retryTimer = null;
    this.watchdogTimer = null;
  }

  private setStatus(patch: Partial<ConnectionStatus>): void {
    this.status = { ...this.status, ...patch };
    this.handlers.onStatus(this.status);
  }

  /** Nur für Tests/Debugging: Verbindung hart trennen, als wäre das Netz weg. */
  simulateDrop(): void {
    this.handleDisconnect();
  }
}
