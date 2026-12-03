import { useEffect, useState, useSyncExternalStore } from 'react';
import { COINS, DEFAULT_TIMEFRAME, TIMEFRAMES, type Timeframe } from '../config';
import { MarketStore, type MarketState } from './marketStore';

const TF_KEY = 'ccp.timeframe';

function initialTimeframe(): Timeframe {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(TF_KEY) : null;
  return (TIMEFRAMES as readonly string[]).includes(saved ?? '') ? (saved as Timeframe) : DEFAULT_TIMEFRAME;
}

export function useMarket(): { store: MarketStore; state: MarketState; setTimeframe: (tf: Timeframe) => void } {
  const [store] = useState(() => new MarketStore(COINS, initialTimeframe()));
  useEffect(() => {
    store.start();
    if (import.meta.env.DEV) (window as unknown as { __market: MarketStore }).__market = store;
    return () => store.stop();
  }, [store]);
  const state = useSyncExternalStore(store.subscribe, store.getState);
  const setTimeframe = (tf: Timeframe) => {
    localStorage.setItem(TF_KEY, tf);
    store.setInterval(tf);
  };
  return { store, state, setTimeframe };
}
