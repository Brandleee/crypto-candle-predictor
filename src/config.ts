/**
 * Zentrale Konfiguration. Neue Coins einfach in COINS ergänzen –
 * alles andere (Streams, Karten, Modell, Tracking) leitet sich davon ab.
 */
export interface CoinConfig {
  /** Binance-Symbol, z. B. "BTCUSDT" */
  symbol: string;
  /** Kurzname für die Anzeige */
  base: string;
  name: string;
  /** Akzentfarbe für das Coin-Logo */
  color: string;
}

export const QUOTE = 'USDT';

const coin = (base: string, name: string, color: string): CoinConfig => ({
  symbol: `${base}${QUOTE}`,
  base,
  name,
  color,
});

export const COINS: CoinConfig[] = [
  coin('BTC', 'Bitcoin', '#f7931a'),
  coin('ETH', 'Ethereum', '#8c8cf7'),
  coin('SOL', 'Solana', '#14f195'),
  coin('BNB', 'BNB', '#f3ba2f'),
  coin('XRP', 'XRP', '#4aa3ff'),
  coin('ADA', 'Cardano', '#3d7bff'),
  coin('DOGE', 'Dogecoin', '#c2a633'),
];

export const TIMEFRAMES = ['1m', '5m', '15m', '1h', '4h', '1d'] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];
export const DEFAULT_TIMEFRAME: Timeframe = '15m';

export const TIMEFRAME_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 5 * 60_000,
  '15m': 15 * 60_000,
  '1h': 60 * 60_000,
  '4h': 4 * 60 * 60_000,
  '1d': 24 * 60 * 60_000,
};

/** Anzahl historischer Kerzen pro Coin beim Start (Binance-Maximum pro Request: 1000). */
export const HISTORY_LIMIT = 1000;
/** Maximale Anzahl Kerzen, die pro Coin im Speicher gehalten wird. */
export const MAX_CANDLES = 1500;

/**
 * Endpunkte in Prioritätsreihenfolge. Die *.binance.vision-Hosts sind die
 * offiziellen Market-Data-Spiegel von Binance und dienen als Fallback, falls
 * die Haupt-Hosts (z. B. regional) nicht erreichbar sind.
 */
export const REST_HOSTS = ['https://api.binance.com', 'https://data-api.binance.vision'];
export const WS_HOSTS = ['wss://stream.binance.com:9443', 'wss://data-stream.binance.vision'];
