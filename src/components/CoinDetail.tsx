import { useEffect, useRef, type ReactNode } from 'react';
import type { CoinConfig, Timeframe } from '../config';
import type { CoinState } from '../data/marketStore';
import { formatCompact, formatPercent, formatPrice } from '../utils/format';
import { CandleChart, type ChartBand, type ChartMarker } from './CandleChart';
import { CoinLogo } from './CoinLogo';

interface Props {
  coin: CoinConfig;
  state: CoinState;
  interval: Timeframe;
  markers?: ChartMarker[];
  band?: ChartBand | null;
  onClose: () => void;
  /** Rechte Spalte neben dem Chart */
  side?: ReactNode;
  /** Panels unter dem Chart */
  children?: ReactNode;
}

export function CoinDetail({ coin, state, interval, markers, band, onClose, side, children }: Props) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [coin.symbol]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const t = state.ticker;
  const price = t?.lastPrice ?? state.candles.at(-1)?.close ?? null;
  return (
    <section ref={ref} className="card detail" aria-label={`${coin.name} Chart`}>
      <div className="detail__head">
        <CoinLogo coin={coin} size={40} />
        <div>
          <h2>
            {coin.name} <span className="muted">{coin.base}/USDT · {interval}</span>
          </h2>
          <div className="stats-row">
            <span>24h Hoch <b>{formatPrice(t?.high)}</b></span>
            <span>24h Tief <b>{formatPrice(t?.low)}</b></span>
            <span>24h Volumen <b>{t ? formatCompact(t.quoteVolume) : '–'} USDT</b></span>
          </div>
        </div>
        <span className="detail__price">$ {formatPrice(price)}</span>
        <span className={`pill ${t && t.changePercent < 0 ? 'pill--down' : 'pill--up'}`}>{formatPercent(t?.changePercent, 2, true)}</span>
        <button className="detail__close" onClick={onClose} aria-label="Chart schließen">
          Schließen ✕
        </button>
      </div>
      <div className="detail__main">
        {state.loading ? (
          <div className="chart skeleton" />
        ) : (
          <CandleChart candles={state.candles} dataKey={`${coin.symbol}:${interval}`} interval={interval} markers={markers} band={band} />
        )}
        <p className="hint chart-legend">
          <span className="legend-item"><span className="legend-swatch legend-swatch--68" /> 68 %-Bereich</span>
          <span className="legend-item"><span className="legend-swatch legend-swatch--95" /> 95 %-Bereich der nächsten Kerze</span>
          <span className="legend-item">· Pfeile: frühere Prognosen (grün = getroffen, rot = verfehlt)</span>
        </p>
        <div className="detail__below">{children}</div>
      </div>
      <aside className="side">{side}</aside>
    </section>
  );
}
