import { memo, useMemo, type ReactNode } from 'react';
import type { CoinConfig } from '../config';
import type { CoinState } from '../data/marketStore';
import { formatPercent, formatPrice } from '../utils/format';
import { CoinLogo } from './CoinLogo';
import { Sparkline } from './Sparkline';

const SPARK_POINTS = 60;

interface Props {
  coin: CoinConfig;
  state: CoinState;
  selected: boolean;
  onSelect: (symbol: string) => void;
  children?: ReactNode;
}

export const CoinCard = memo(function CoinCard({ coin, state, selected, onSelect, children }: Props) {
  const lastCandle = state.candles[state.candles.length - 1];
  const price = state.ticker?.lastPrice ?? lastCandle?.close ?? null;
  const change = state.ticker?.changePercent ?? null;
  const closes = useMemo(
    () => state.candles.slice(-SPARK_POINTS).map((c) => c.close),
    [state.candles],
  );

  return (
    <article
      className={`card coin-card${selected ? ' is-selected' : ''}`}
      onClick={() => onSelect(coin.symbol)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(coin.symbol))}
      tabIndex={0}
      role="button"
      aria-pressed={selected}
      aria-label={`${coin.name} – Chart öffnen`}
    >
      <header className="coin-card__head">
        <CoinLogo coin={coin} />
        <div className="coin-card__title">
          <strong>{coin.base}</strong>
          <span className="muted">{coin.name}</span>
        </div>
        <span className={`pill ${change == null ? '' : change >= 0 ? 'pill--up' : 'pill--down'}`} title="Veränderung 24 h">
          {formatPercent(change, 2, true)}
        </span>
      </header>
      <div className="coin-card__price">
        <span className="currency">$</span>
        <span className="tabular">{formatPrice(price)}</span>
      </div>
      <div className="coin-card__spark">
        {state.loading ? <div className="skeleton" style={{ height: 48 }} /> : <Sparkline values={closes} />}
      </div>
      {state.error && <p className="error-text">Fehler: {state.error}</p>}
      {children}
    </article>
  );
});
