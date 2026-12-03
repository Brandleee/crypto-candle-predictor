import { useEffect, useState, useSyncExternalStore } from 'react';
import type { MarketStore } from '../data/marketStore';
import { AnalysisStore } from './analysisStore';

export function useAnalysis(market: MarketStore) {
  const [store] = useState(() => new AnalysisStore(market));
  // Vor dem Market-Start abonnieren, damit kein "Kerze abgeschlossen"-Ereignis verloren geht
  useEffect(() => {
    store.start();
    if (import.meta.env.DEV) (window as unknown as { __analysis: AnalysisStore }).__analysis = store;
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  return { analysisStore: store, analysis: state };
}
