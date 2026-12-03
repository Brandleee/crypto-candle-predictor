import { useEffect, useState, useSyncExternalStore } from 'react';
import type { MarketPool } from '../data/marketPool';
import { AnalysisStore } from './analysisStore';

export function useAnalysis(pool: MarketPool) {
  const [store] = useState(() => new AnalysisStore(pool.all()));
  // Vor dem Laden der Historie abonnieren, damit kein "Kerze abgeschlossen"-Ereignis verloren geht
  useEffect(() => {
    store.start();
    if (import.meta.env.DEV) (window as unknown as { __analysis: AnalysisStore }).__analysis = store;
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  return { analysisStore: store, analysis: state };
}
