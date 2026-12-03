import { useCallback, useMemo, useState } from 'react';
import { COINS } from './config';
import { computeStats } from './data/predictionLog';
import { useMarket } from './data/useMarket';
import { useAnalysis } from './model/useAnalysis';
import { analysisKey } from './model/analysisStore';
import { CoinDetail } from './components/CoinDetail';
import { CoinCard } from './components/CoinCard';
import { ConnectionBadge } from './components/ConnectionBadge';
import { TimeframeSelector } from './components/TimeframeSelector';
import { PredictionSummary } from './components/PredictionSummary';
import { CoinTrackingPanel, DirectionPanel, VolatilityPanel } from './components/AnalysisPanels';
import { TrackingSection } from './components/TrackingSection';
import type { ChartMarker } from './components/CandleChart';

export default function App() {
  const { pool, state, setTimeframe } = useMarket();
  const { analysisStore, analysis } = useAnalysis(pool);
  const [selected, setSelected] = useState<string | null>(null);
  const onSelect = useCallback((s: string) => setSelected((cur) => (cur === s ? null : s)), []);
  const onClose = useCallback(() => setSelected(null), []);
  const interval = state.interval;

  /** Nur Analysen des aktuell gewählten Zeitrahmens anzeigen */
  const current = (symbol: string) => {
    return analysis.analyses[analysisKey(symbol, interval)];
  };

  const liveStats = useMemo(
    () =>
      Object.fromEntries(
        COINS.map((c) => [c.symbol, computeStats(analysis.log, analysis.totals, { symbol: c.symbol, interval })]),
      ),
    [analysis.log, analysis.totals, interval],
  );

  const selectedCoin = COINS.find((c) => c.symbol === selected);
  const selectedAnalysis = selectedCoin ? current(selectedCoin.symbol) : undefined;
  const selectedLog = useMemo(
    () => (selected ? analysis.log.filter((p) => p.symbol === selected && p.interval === interval) : []),
    [analysis.log, selected, interval],
  );
  const markers = useMemo<ChartMarker[]>(
    () =>
      selectedLog
        .filter((p) => p.outcome !== undefined && p.hit !== undefined)
        .map((p) => ({ openTime: p.targetOpenTime, kind: p.hit ? 'hit' : 'miss', text: p.hit ? '✓' : '✗' })),
    [selectedLog],
  );
  const band = useMemo(
    () =>
      selectedAnalysis
        ? {
            openTime: selectedAnalysis.targetOpenTime,
            band68: selectedAnalysis.volatility.band68,
            band95: selectedAnalysis.volatility.band95,
          }
        : null,
    [selectedAnalysis],
  );

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand__mark" aria-hidden>
            <i className="g" />
            <i className="r" />
          </span>
          <div>
            <h1>Candle Predictor</h1>
            <p className="muted">Live-Kurse &amp; Prognose der nächsten Kerze</p>
          </div>
        </div>
        <div className="topbar__controls">
          <TimeframeSelector value={interval} onChange={setTimeframe} />
          <ConnectionBadge status={state.status} background={state.background} />
        </div>
      </header>

      <main>
        {selectedCoin && (
          <CoinDetail
            coin={selectedCoin}
            state={state.coins[selectedCoin.symbol]}
            interval={interval}
            markers={markers}
            band={band}
            onClose={onClose}
            side={
              selectedAnalysis ? (
                <DirectionPanel analysis={selectedAnalysis} interval={interval} />
              ) : (
                <div className="panel">
                  <h3>Modell</h3>
                  <div className="skeleton" style={{ height: 160 }} />
                </div>
              )
            }
          >
            {selectedAnalysis && <VolatilityPanel analysis={selectedAnalysis} />}
            <CoinTrackingPanel stats={liveStats[selectedCoin.symbol]} recent={selectedLog.slice(-40)} interval={interval} />
          </CoinDetail>
        )}

        <section className="grid" aria-label="Coins">
          {COINS.map((coin) => (
            <CoinCard
              key={coin.symbol}
              coin={coin}
              state={state.coins[coin.symbol]}
              selected={selected === coin.symbol}
              onSelect={onSelect}
            >
              <PredictionSummary
                analysis={current(coin.symbol)}
                interval={interval}
                live={liveStats[coin.symbol]}
                loading={state.coins[coin.symbol].loading}
              />
            </CoinCard>
          ))}
        </section>

        <TrackingSection log={analysis.log} totals={analysis.totals} interval={interval} onReset={() => analysisStore.resetLog()} />
      </main>

      <footer className="footer">
        Daten: Binance Market Data (öffentliche REST- und WebSocket-API, ohne API-Key). Prognosen sind ein statistisches Experiment –
        Kerzenrichtungen sind kaum vorhersagbar. <strong>Keine Anlageberatung.</strong>
      </footer>
    </div>
  );
}
