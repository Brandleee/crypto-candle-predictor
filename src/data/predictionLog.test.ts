import { describe, expect, it } from 'vitest';
import {
  MAX_ENTRIES,
  addPrediction,
  addToTotals,
  computeStats,
  loadLog,
  loadTotals,
  newlyResolved,
  predictionId,
  resolvePredictions,
  saveLog,
  saveTotals,
  trimLog,
  type LoggedPrediction,
} from './predictionLog';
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

    const s = computeStats(log, addToTotals({}, log));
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

  it('zählt unbegrenzt weiter, auch wenn die Detailliste gekürzt wird', () => {
    let log: LoggedPrediction[] = [];
    let totals = {};
    const n = MAX_ENTRIES + 500;
    for (let i = 0; i < n; i++) {
      const t = i * 60_000;
      log = addPrediction(log, pred(t, 0.6));
      const before = log;
      log = resolvePredictions(log, 'BTCUSDT', '1m', [candle(t, 100, i % 2 ? 100.5 : 99.5)]);
      totals = addToTotals(totals, newlyResolved(before, log));
    }
    expect(log).toHaveLength(MAX_ENTRIES);
    const s = computeStats(log, totals, { symbol: 'BTCUSDT', interval: '1m' });
    expect(s.scored).toBe(n);
    expect(s.hits).toBe(n / 2);
    expect(computeStats(log, totals, { interval: '5m' }).scored).toBe(0);
  });

  it('baut fehlende Zähler einmalig aus der vorhandenen Liste auf (Migration)', () => {
    const log = resolvePredictions([pred(0, 0.6), pred(60_000, 0.4)], 'BTCUSDT', '1m', [candle(0, 100, 101)]);
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    const totals = loadTotals(log, storage);
    expect(totals['BTCUSDT|1m']).toMatchObject({ resolved: 1, scored: 1, hits: 1 });
    saveTotals({ 'BTCUSDT|1m': { ...totals['BTCUSDT|1m'], hits: 99 } }, storage);
    expect(loadTotals(log, storage)['BTCUSDT|1m'].hits).toBe(99); // gespeicherte Zähler haben Vorrang
    expect(computeStats(log, totals).pending).toBe(1);
  });

  it('kürzt nur ausgewertete Einträge, offene bleiben erhalten (z. B. 1d-Prognosen)', () => {
    const open1d = { ...pred(0, 0.6), id: 'BTCUSDT|1d|0', interval: '1d' as const };
    const resolved = Array.from({ length: 10 }, (_, i) => ({ ...pred((i + 1) * 60_000, 0.6), outcome: 'green' as const, hit: true }));
    const out = trimLog([open1d, ...resolved, pred(999 * 60_000, 0.5)], 5);
    expect(out).toHaveLength(5);
    expect(out[0].id).toBe('BTCUSDT|1d|0'); // älteste, aber offen → bleibt
    expect(out.at(-1)!.outcome).toBeUndefined();
    expect(out.slice(1, 4).map((p) => p.targetOpenTime)).toEqual([8, 9, 10].map((i) => i * 60_000));
  });
});
