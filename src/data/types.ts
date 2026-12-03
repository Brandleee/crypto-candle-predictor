export interface Candle {
  /** Öffnungszeit in ms (UTC) */
  openTime: number;
  /** Schlusszeit in ms (UTC), bei Binance openTime + Intervall - 1 */
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  /** true, sobald die Kerze abgeschlossen ist */
  closed: boolean;
}

export interface Ticker24h {
  lastPrice: number;
  openPrice: number;
  changePercent: number;
  high: number;
  low: number;
  quoteVolume: number;
}

export type ConnectionState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'offline';

export interface ConnectionStatus {
  state: ConnectionState;
  host: string | null;
  attempt: number;
  /** Zeitpunkt (ms) des nächsten Verbindungsversuchs, falls geplant */
  nextRetryAt: number | null;
  lastMessageAt: number | null;
}
