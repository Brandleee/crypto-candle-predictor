import type { Timeframe } from '../config';
import type { LoggedPrediction, TrackingStats } from '../data/predictionLog';
import type { Analysis } from '../model/predictor';
import { REGIME_HIGH, REGIME_LOW } from '../model/volatility';
import { formatCandleTime, formatNumber, formatPercent, formatPrice } from '../utils/format';
import { ProbBar } from './ProbBar';
import { RegimePill } from './RegimePill';

const pct = (x: number, d = 1) => formatPercent(x * 100, d);

export function DirectionPanel({ analysis, interval }: { analysis: Analysis; interval: Timeframe }) {
  const d = analysis.direction;
  const bt = d.backtest;
  const maxAbs = Math.max(0.05, ...d.contributions.map((c) => Math.abs(c.contribution)));
  const sorted = [...d.contributions].sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
  return (
    <div className="panel">
      <h3>Richtung · Kerze ab {formatCandleTime(analysis.targetOpenTime, interval)}</h3>
      <div className="prediction__values">
        <span className="up">{pct(d.probGreen, 1)} grün</span>
        <span className="down">{pct(1 - d.probGreen, 1)} rot</span>
      </div>
      <ProbBar probGreen={d.probGreen} />
      <div className="contrib" aria-label="Beiträge der Features">
        {sorted.map((c) => {
          const w = (Math.abs(c.contribution) / maxAbs) * 50;
          return (
            <div className="contrib__row" key={c.key} title={`Feature-Wert ${formatNumber(c.value, 4)}; Beitrag zum Logit ${formatNumber(c.contribution, 3)}`}>
              <span>{c.label}</span>
              <span className="contrib__bar">
                <span
                  style={{
                    left: c.contribution >= 0 ? '50%' : `${50 - w}%`,
                    width: `${w}%`,
                    background: c.contribution >= 0 ? 'var(--green)' : 'var(--red)',
                  }}
                />
              </span>
              <span className="contrib__val">{c.contribution >= 0 ? '+' : '−'}{formatNumber(Math.abs(c.contribution), 2)}</span>
            </div>
          );
        })}
      </div>
      <p className="hint">Beitrag jedes Features zum Logit (grün = spricht für eine grüne Kerze).</p>
      <dl className="kv">
        <dt>Backtest-Trefferquote</dt>
        <dd>{bt ? pct(bt.accuracy) : '–'}</dd>
        <dt>Baseline (häufigere Farbe)</dt>
        <dd>{bt ? pct(bt.baselineAccuracy) : '–'}</dd>
        <dt>Vorsprung</dt>
        <dd className={bt && bt.accuracy >= bt.baselineAccuracy ? 'edge-pos' : 'edge-neg'}>
          {bt ? `${formatNumber((bt.accuracy - bt.baselineAccuracy) * 100, 1)} pp` : '–'}
        </dd>
        <dt>Log-Loss (Zufall = 0,693)</dt>
        <dd>{bt ? formatNumber(bt.logLoss, 3) : '–'}</dd>
        <dt>Out-of-Sample-Kerzen</dt>
        <dd>{bt?.n ?? '–'}</dd>
        <dt>Anteil grün (OOS)</dt>
        <dd>{bt ? pct(bt.greenShare) : '–'}</dd>
        <dt>Trainiert auf</dt>
        <dd>{d.trainedOn} Kerzen</dd>
      </dl>
    </div>
  );
}

export function VolatilityPanel({ analysis }: { analysis: Analysis }) {
  const v = analysis.volatility;
  const m = v.model;
  const bt = v.backtest;
  const calib = (actual: number, ideal: number) => {
    const off = Math.abs(actual - ideal);
    return off < 0.03 ? 'edge-pos' : off < 0.07 ? '' : 'edge-neg';
  };
  return (
    <div className="panel">
      <h3>Volatilität · {m.method}</h3>
      <div className="vol-headline">
        <span>
          Nächste Kerze: <b>±{formatPercent(v.sigma * 100, 2)}</b> <span className="muted">(68 %-Bereich)</span>
        </span>
        {v.regime && <RegimePill regime={v.regime} />}
      </div>
      <dl className="kv">
        <dt>68 % (±1σ)</dt>
        <dd>{formatPrice(v.band68[0])} – {formatPrice(v.band68[1])}</dd>
        <dt>95 % (±1,96σ)</dt>
        <dd>{formatPrice(v.band95[0])} – {formatPrice(v.band95[1])}</dd>
        <dt>Bezug (letzter Schluss)</dt>
        <dd>{formatPrice(analysis.refPrice)}</dd>
        <dt>Parameter</dt>
        <dd>
          {m.method === 'EWMA'
            ? `λ = ${formatNumber(m.beta, 2)}`
            : `α = ${formatNumber(m.alpha, 3)}, β = ${formatNumber(m.beta, 3)}`}
        </dd>
      </dl>
      <h3>Kalibrierung (Walk-forward)</h3>
      {bt ? (
        <dl className="kv">
          <dt>Schluss im 68 %-Band <span className="faint">(ideal 68 %)</span></dt>
          <dd className={calib(bt.coverage68, 0.6827)}>{pct(bt.coverage68)}</dd>
          <dt>Schluss im 95 %-Band <span className="faint">(ideal 95 %)</span></dt>
          <dd className={calib(bt.coverage95, 0.95)}>{pct(bt.coverage95)}</dd>
          <dt>Ø prognost. σ / realisiert</dt>
          <dd>
            {formatPercent(bt.meanSigma * 100, 3)} / {formatPercent(bt.realizedSigma * 100, 3)}
          </dd>
          <dt>Testkerzen</dt>
          <dd>{bt.n}</dd>
        </dl>
      ) : (
        <p className="hint">Zu wenig Daten für den Backtest.</p>
      )}
      {v.regime && (
        <p className="hint">
          Regime: σ-Prognose = {formatNumber(v.regime.ratio, 2)}× {v.regime.source}. Ruhig &lt; {formatNumber(REGIME_LOW, 2)}×,
          hoch &gt; {formatNumber(REGIME_HIGH, 2)}×.
        </p>
      )}
    </div>
  );
}

export function CoinTrackingPanel({ stats, recent, interval }: { stats: TrackingStats; recent: LoggedPrediction[]; interval: Timeframe }) {
  return (
    <div className="panel">
      <h3>Live-Tracking · {interval}</h3>
      <dl className="kv">
        <dt>Richtung getroffen</dt>
        <dd>{stats.scored ? `${stats.hits}/${stats.scored} (${pct(stats.hitRate, 0)})` : '–'}</dd>
        <dt>Im 68 %- / 95 %-Band</dt>
        <dd>{stats.resolved ? `${pct(stats.in68 / stats.resolved, 0)} / ${pct(stats.in95 / stats.resolved, 0)}` : '–'}</dd>
        <dt>Offen</dt>
        <dd>{stats.pending}</dd>
      </dl>
      {recent.length > 0 && (
        <div className="mini-history" aria-label="Letzte Prognosen">
          {recent.map((p) => (
            <span
              key={p.id}
              className={`dot ${p.outcome === undefined ? 'dot--pending' : p.hit === undefined ? 'dot--doji' : p.hit ? 'dot--hit' : 'dot--miss'}`}
              title={`${formatCandleTime(p.targetOpenTime, p.interval)}: ${p.predicted === 'green' ? 'grün' : 'rot'} (${pct(p.predicted === 'green' ? p.probGreen : 1 - p.probGreen, 0)}) → ${
                p.outcome === undefined ? 'offen' : p.outcome === 'doji' ? 'Doji' : p.outcome === 'green' ? 'grün' : 'rot'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}
