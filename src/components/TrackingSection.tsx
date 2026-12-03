import { useMemo, useState } from 'react';
import { COINS, type Timeframe } from '../config';
import { computeStats, type LoggedPrediction, type Totals } from '../data/predictionLog';
import { formatCandleTime, formatPercent, formatPrice } from '../utils/format';

interface Props {
  log: LoggedPrediction[];
  totals: Totals;
  interval: Timeframe;
  onReset: () => void;
}

const pct = (x: number) => (Number.isFinite(x) ? formatPercent(x * 100, 1) : '–');
const colorTag = (c: 'green' | 'red' | 'doji' | undefined) =>
  c === undefined ? <span className="tag tag--neutral">offen</span>
  : c === 'doji' ? <span className="tag tag--neutral">Doji</span>
  : <span className={`tag tag--${c}`}>{c === 'green' ? '▲ grün' : '▼ rot'}</span>;

export function TrackingSection({ log, totals, interval, onReset }: Props) {
  const [scope, setScope] = useState<'interval' | 'all'>('interval');
  const filtered = useMemo(() => (scope === 'all' ? log : log.filter((p) => p.interval === interval)), [log, interval, scope]);
  const iv = scope === 'all' ? undefined : interval;
  const total = useMemo(() => computeStats(log, totals, { interval: iv }), [log, totals, iv]);
  const perCoin = useMemo(
    () => COINS.map((c) => ({ coin: c, s: computeStats(log, totals, { symbol: c.symbol, interval: iv }) })),
    [log, totals, iv],
  );
  const recent = useMemo(() => [...filtered].sort((a, b) => b.createdAt - a.createdAt).slice(0, 30), [filtered]);
  const byBase = (symbol: string) => COINS.find((c) => c.symbol === symbol)?.base ?? symbol;

  return (
    <>
      <div className="section-title">
        <h2>Live-Tracking</h2>
        <div className="topbar__controls">
          <div className="segmented" role="radiogroup" aria-label="Umfang">
            <button role="radio" aria-checked={scope === 'interval'} className={scope === 'interval' ? 'is-active' : ''} onClick={() => setScope('interval')}>
              Nur {interval}
            </button>
            <button role="radio" aria-checked={scope === 'all'} className={scope === 'all' ? 'is-active' : ''} onClick={() => setScope('all')}>
              Alle Zeitrahmen
            </button>
          </div>
          <button
            className="btn btn--danger"
            onClick={() => window.confirm('Alle gespeicherten Prognosen löschen?') && onReset()}
            disabled={log.length === 0 && Object.keys(totals).length === 0}
          >
            Zurücksetzen
          </button>
        </div>
      </div>
      <section className="card tracking">
        <div className="tracking__summary">
          <div className="stat"><span>Ausgewertet</span><strong>{total.scored}</strong></div>
          <div className="stat"><span>Richtung getroffen</span><strong>{total.scored ? pct(total.hitRate) : '–'}</strong></div>
          <div className="stat"><span>Im 68 %-Band</span><strong>{total.resolved ? pct(total.in68 / total.resolved) : '–'}</strong></div>
          <div className="stat"><span>Im 95 %-Band</span><strong>{total.resolved ? pct(total.in95 / total.resolved) : '–'}</strong></div>
          <div className="stat"><span>Offen</span><strong>{total.pending}</strong></div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Coin</th>
                <th className="num">Ausgewertet</th>
                <th className="num">Treffer</th>
                <th className="num">Trefferquote</th>
                <th className="num">68 %-Band</th>
                <th className="num">95 %-Band</th>
                <th className="num">Offen</th>
              </tr>
            </thead>
            <tbody>
              {perCoin.map(({ coin, s }) => (
                <tr key={coin.symbol}>
                  <td>{coin.base}</td>
                  <td className="num">{s.scored}</td>
                  <td className="num">{s.hits}</td>
                  <td className="num">{s.scored ? pct(s.hitRate) : '–'}</td>
                  <td className="num">{s.resolved ? pct(s.in68 / s.resolved) : '–'}</td>
                  <td className="num">{s.resolved ? pct(s.in95 / s.resolved) : '–'}</td>
                  <td className="num">{s.pending}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Kerze</th>
                <th>Coin</th>
                <th>TF</th>
                <th>Prognose</th>
                <th className="num">P(grün)</th>
                <th>Ergebnis</th>
                <th className="num">Schluss</th>
                <th>Band</th>
              </tr>
            </thead>
            <tbody>
              {recent.length === 0 && (
                <tr>
                  <td colSpan={8} className="muted">Noch keine Prognosen – sie werden bei jeder abgeschlossenen Kerze gespeichert.</td>
                </tr>
              )}
              {recent.map((p) => (
                <tr key={p.id}>
                  <td>{formatCandleTime(p.targetOpenTime, p.interval)}</td>
                  <td>{byBase(p.symbol)}</td>
                  <td>{p.interval}</td>
                  <td>{colorTag(p.predicted)}</td>
                  <td className="num">{formatPercent(p.probGreen * 100, 1)}</td>
                  <td>
                    {colorTag(p.outcome)} {p.hit === true && '✓'}
                    {p.hit === false && '✗'}
                  </td>
                  <td className="num">{p.close != null ? formatPrice(p.close) : '–'}</td>
                  <td>{p.outcome === undefined ? '–' : p.in68 ? '68 %' : p.in95 ? '95 %' : 'außerhalb'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">
          Gespeichert im localStorage dieses Browsers: Die Zähler sind unbegrenzt, die Liste zeigt die letzten 30 Prognosen. Pro Kerze zählt die erste Prognose; Doji-Kerzen (Schluss = Eröffnung) werden bei der
          Trefferquote nicht gewertet.
        </p>
      </section>
    </>
  );
}
