import { describe, expect, it } from 'vitest';
import { addPrediction, computeStats, loadLog, predictionId, resolvePredictions, saveLog, type LoggedPrediction } from './predictionLog';
import type { Candle } from './types';

const pred = (t: number, probGreen: number): LoggedPrediction => ({
  id: predictionId('BTCUSDT', '1m', t),
  symbol: 'BTCUSDT',
  interval: '1m',
  targetOpenTime: t,
  createdAt: t,
  probGreen,
  predicted: probGreen >= 0.5 ? 'green' : 'red',
  refPrice: 100,
  band68: [99, 101],
  band95: [98, 102],
});
const candle = (t: number, open: number, close: number, closed = true): Candle => ({
  openTime: t, closeTime: t + 59_999, open, close, high: Math.max(open, close), low: Math.min(open, close), volume: 1, closed,
});

describe('predictionLog', () => {
  it('speichert jede Zielkerze nur einmal (erste Prognose zählt)', () => {
    let log = addPrediction([], pred(0, 0.6));
    log = addPrediction(log, pred(0, 0.2));
    expect(log).toHaveLength(1);
    expect(log[0].probGreen).toBe(0.6);
  });

  it('wertet abgeschlossene Kerzen aus, laufende nicht', () => {
    let log = [pred(0, 0.6), pred(60_000, 0.4), pred(120_000, 0.7), pred(180_000, 0.5)];
    log = resolvePredictions(log, 'BTCUSDT', '1m', [
      candle(0, 100, 100.5), // grün, im 68 %-Band → Treffer
      candle(60_000, 100, 101.5), // grün, Prognose rot → Fehler, nur im 95 %-Band
      candle(120_000, 100, 100), // Doji
      candle(180_000, 100, 103, false), // läuft noch
    ]);
    expect(log.map((p) => p.outcome)).toEqual(['green', 'green', 'doji', undefined]);
    expect(log.map((p) => p.hit)).toEqual([true, false, undefined, undefined]);
    expect(log[1].in68).toBe(false);
    expect(log[1].in95).toBe(true);

    const s = computeStats(log);
    expect(s).toMatchObject({ total: 4, pending: 1, resolved: 3, scored: 2, hits: 1, dojis: 1, in68: 2, in95: 3 });
    expect(s.hitRate).toBe(0.5);
  });

  it('ignoriert andere Coins/Zeitrahmen', () => {
    const log = [pred(0, 0.6)];
    expect(resolvePredictions(log, 'ETHUSDT', '1m', [candle(0, 1, 2)])).toBe(log);
    expect(resolvePredictions(log, 'BTCUSDT', '5m', [candle(0, 1, 2)])).toBe(log);
  });

  it('übersteht defekte Speicherinhalte', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    saveLog([pred(0, 0.6)], storage);
    expect(loadLog(storage)).toHaveLength(1);
    mem.set('ccp.predictions.v1', '{kaputt');
    expect(loadLog(storage)).toEqual([]);
  });
});
