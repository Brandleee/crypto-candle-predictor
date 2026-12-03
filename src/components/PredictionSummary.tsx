import type { Timeframe } from '../config';
import type { TrackingStats } from '../data/predictionLog';
import type { Analysis } from '../model/predictor';
import { formatCandleTime, formatPercent, formatPrice } from '../utils/format';
import { ProbBar } from './ProbBar';
import { RegimePill } from './RegimePill';

interface Props {
  analysis: Analysis | undefined;
  interval: Timeframe;
  live: TrackingStats;
  loading: boolean;
}

/** Kompakte Prognose-Anzeige in der Coin-Karte. */
export function PredictionSummary({ analysis, interval, live, loading }: Props) {
  if (!analysis) {
    return (
      <div className="prediction">
        <div className="prediction__label">
          <span className="muted">{loading ? 'Lade Historie …' : 'Trainiere Modell …'}</span>
        </div>
        <div className="skeleton" style={{ height: 8 }} />
      </div>
    );
  }
  const { direction: d, volatility: v } = analysis;
  const g = d.probGreen * 100;
  const bt = d.backtest;
  const edge = bt ? (bt.accuracy - bt.baselineAccuracy) * 100 : NaN;
  return (
    <div className="prediction">
      <div className="prediction__label">
        <span>
          <strong>Nächste Kerze</strong> <span className="muted">ab {formatCandleTime(analysis.targetOpenTime, interval)}</span>
        </span>
        {v.regime && <RegimePill regime={v.regime} />}
      </div>
      <div className="prediction__values" aria-label={`Nächste Kerze: ${Math.round(g)} Prozent grün, ${Math.round(100 - g)} Prozent rot`}>
        <span className="up">{formatPercent(g, 0)} grün</span>
        <span className="down">{formatPercent(100 - g, 0)} rot</span>
      </div>
      <ProbBar probGreen={d.probGreen} />
      <div className="stats-row">
        {bt ? (
          <span title={`Walk-forward, ${bt.n} Out-of-Sample-Kerzen`}>
            Backtest <b>{formatPercent(bt.accuracy * 100, 1)}</b> · Baseline <b>{formatPercent(bt.baselineAccuracy * 100, 1)}</b>{' '}
            <b className={edge >= 0 ? 'edge-pos' : 'edge-neg'}>
              ({edge >= 0 ? '+' : '−'}
              {Math.abs(edge).toFixed(1).replace('.', ',')} pp)
            </b>
          </span>
        ) : (
          <span>Backtest: zu wenig Daten</span>
        )}
        <span title="Live-Tracking: ausgewertete Prognosen (ohne Doji)">
          Live <b>{live.scored ? `${live.hits}/${live.scored} (${formatPercent(live.hitRate * 100, 0)})` : '–'}</b>
        </span>
      </div>
      <div className="stats-row" title="Erwartete Schwankung der nächsten Kerze (±1σ um den letzten Schlusskurs)">
        <span>
          Schwankung <b>±{formatPercent(v.sigma * 100, 2)}</b> (68 %-Bereich)
        </span>
        <span>
          <b>{formatPrice(v.band68[0])} – {formatPrice(v.band68[1])}</b> USDT
        </span>
      </div>
    </div>
  );
}
