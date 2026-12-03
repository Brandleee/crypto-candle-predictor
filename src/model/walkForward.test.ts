import { describe, expect, it } from 'vitest';
import { rng } from '../test/helpers';
import type { Dataset } from './features';
import { walkForward } from './walkForward';

function dataset(n: number, label: (i: number, x: number[]) => number, seed = 5): Dataset {
  const r = rng(seed);
  const X: number[][] = [];
  const y: number[] = [];
  for (let i = 0; i < n; i++) {
    const x = [r() - 0.5, r() - 0.5];
    X.push(x);
    y.push(label(i, x));
  }
  return { X, y, index: X.map((_, i) => i) };
}

describe('walkForward', () => {
  it('testet nur außerhalb des ersten Trainingsfensters', () => {
    const ds = dataset(600, (_, x) => (x[0] > 0 ? 1 : 0));
    const bt = walkForward(ds)!;
    expect(bt.predictions[0].sample).toBe(300);
    expect(bt.n).toBe(300);
    expect(bt.accuracy).toBeGreaterThan(0.95);
  });

  it('ist auf reinem Rauschen nicht besser als Zufall (kein Leck)', () => {
    const r = rng(99);
    const ds = dataset(1000, () => (r() < 0.5 ? 1 : 0));
    const bt = walkForward(ds)!;
    expect(Math.abs(bt.accuracy - 0.5)).toBeLessThan(0.07);
  });

  it('Baseline tippt die im Training häufigere Farbe', () => {
    const r = rng(3);
    const ds = dataset(800, () => (r() < 0.65 ? 1 : 0));
    const bt = walkForward(ds)!;
    expect(bt.predictions.every((p) => p.baseline === 1)).toBe(true);
    expect(bt.baselineAccuracy).toBeCloseTo(bt.greenShare, 10);
  });

  it('nutzt keine Zukunftsdaten: Ändern späterer Labels ändert frühere Prognosen nicht', () => {
    const ds = dataset(600, (_, x) => (x[0] + x[1] > 0 ? 1 : 0));
    const a = walkForward(ds)!;
    const y2 = ds.y.map((v, i) => (i >= 450 ? 1 - v : v));
    const b = walkForward({ ...ds, y: y2 })!;
    const before = (bt: typeof a) => bt.predictions.filter((p) => p.sample < 450).map((p) => p.probGreen);
    expect(before(b)).toEqual(before(a));
  });

  it('gibt null zurück, wenn zu wenig Daten vorhanden sind', () => {
    expect(walkForward(dataset(100, () => 1))).toBeNull();
  });
});
