import { useEffect, useState, useSyncExternalStore } from 'react';
import { DEFAULT_TIMEFRAME, TIMEFRAMES, type Timeframe } from '../config';
import { MarketPool } from './marketPool';

const TF_KEY = 'ccp.timeframe';

function initialTimeframe(): Timeframe {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(TF_KEY) : null;
  return (TIMEFRAMES as readonly string[]).includes(saved ?? '') ? (saved as Timeframe) : DEFAULT_TIMEFRAME;
}

export function useMarket() {
  const [pool] = useState(() => new MarketPool(initialTimeframe()));
  useEffect(() => {
    void pool.start();
    if (import.meta.env.DEV) (window as unknown as { __market: MarketPool }).__market = pool;
    return () => pool.stop();
  }, [pool]);
  const state = useSyncExternalStore(pool.subscribe, pool.getState);
  const setTimeframe = (tf: Timeframe) => {
    try {
      localStorage.setItem(TF_KEY, tf);
    } catch {
      /* ignorieren */
    }
    pool.select(tf);
  };
  return { pool, state, setTimeframe };
}
