import { REST_HOSTS, type Timeframe } from '../config';
import type { Candle, Ticker24h } from './types';

/** Rohformat einer Binance-Kline: [openTime, open, high, low, close, volume, closeTime, ...] */
export type RawKline = [number, string, string, string, string, string, number, ...unknown[]];

export function parseKline(raw: RawKline, now = Date.now()): Candle {
  return {
    openTime: raw[0],
    open: Number(raw[1]),
    high: Number(raw[2]),
    low: Number(raw[3]),
    close: Number(raw[4]),
    volume: Number(raw[5]),
    closeTime: raw[6],
    closed: raw[6] < now,
  };
}

interface RawTicker {
  symbol: string;
  lastPrice: string;
  openPrice: string;
  priceChangePercent: string;
  highPrice: string;
  lowPrice: string;
  quoteVolume: string;
}

export function parseTicker(raw: RawTicker): Ticker24h {
  return {
    lastPrice: Number(raw.lastPrice),
    openPrice: Number(raw.openPrice),
    changePercent: Number(raw.priceChangePercent),
    high: Number(raw.highPrice),
    low: Number(raw.lowPrice),
    quoteVolume: Number(raw.quoteVolume),
  };
}

/** Index des zuletzt erfolgreichen Hosts – spätere Requests starten dort. */
let preferredHost = 0;

export class BinanceHttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * GET mit Host-Fallback: Schlägt ein Host fehl (Netzwerkfehler, 451/403 Geo-Sperre,
 * 5xx), wird der nächste probiert. 4xx-Fehler wegen ungültiger Parameter werden
 * direkt geworfen, weil ein anderer Host daran nichts ändert.
 */
async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let lastError: unknown = null;
  for (let i = 0; i < REST_HOSTS.length; i++) {
    const idx = (preferredHost + i) % REST_HOSTS.length;
    try {
      const res = await fetch(REST_HOSTS[idx] + path, { signal });
      if (res.ok) {
        preferredHost = idx;
        return (await res.json()) as T;
      }
      const err = new BinanceHttpError(res.status, `HTTP ${res.status} von ${REST_HOSTS[idx]}`);
      if (res.status === 400) throw err;
      lastError = err;
    } catch (e) {
      if (signal?.aborted || (e instanceof BinanceHttpError && e.status === 400)) throw e;
      lastError = e;
    }
  }
  throw lastError ?? new Error('Kein REST-Host erreichbar');
}

export async function fetchKlines(
  symbol: string,
  interval: Timeframe,
  limit: number,
  signal?: AbortSignal,
): Promise<Candle[]> {
  const raw = await getJson<RawKline[]>(
    `/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`,
    signal,
  );
  const now = Date.now();
  return raw.map((k) => parseKline(k, now));
}

export async function fetchTickers(
  symbols: string[],
  signal?: AbortSignal,
): Promise<Record<string, Ticker24h>> {
  const param = encodeURIComponent(JSON.stringify(symbols));
  const raw = await getJson<RawTicker[]>(`/api/v3/ticker/24hr?symbols=${param}`, signal);
  const out: Record<string, Ticker24h> = {};
  for (const t of raw) out[t.symbol] = parseTicker(t);
  return out;
}
