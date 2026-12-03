import { describe, expect, it } from 'vitest';
import { gaussian, rng } from '../test/helpers';
import { contributions, fitLogistic, predictProba, sigmoid, solve } from './logistic';

describe('solve', () => {
  it('löst ein lineares Gleichungssystem', () => {
    const x = solve([[2, 1, 0], [1, 3, 1], [0, 1, 4]], [3, 10, 25]);
    expect(x[0]).toBeCloseTo(1, 12);
    expect(x[1]).toBeCloseTo(1, 12);
    expect(x[2]).toBeCloseTo(6, 12);
  });
});

describe('fitLogistic', () => {
  const rand = rng(42);
  const g = gaussian(rand);
  const X: number[][] = [];
  const y: number[] = [];
  for (let i = 0; i < 2000; i++) {
    const x = [g(), g() * 10 + 5, g()];
    // wahres Modell: logit = 1.5·x0 − 0.2·(x1−5) ; x2 ist Rauschen
    const p = sigmoid(1.5 * x[0] - 0.2 * (x[1] - 5));
    X.push(x);
    y.push(rand() < p ? 1 : 0);
  }

  it('findet die richtigen Vorzeichen und ignoriert Rauschen', () => {
    const m = fitLogistic(X, y, { l2: 0.001 });
    expect(m.weights[0]).toBeGreaterThan(1);
    expect(m.weights[1]).toBeLessThan(-1); // standardisiert: −0.2 · 10
    expect(Math.abs(m.weights[2])).toBeLessThan(0.15);
    expect(predictProba(m, [2, 5, 0])).toBeGreaterThan(0.9);
    expect(predictProba(m, [-2, 5, 0])).toBeLessThan(0.1);
  });

  it('stärkere Regularisierung schrumpft die Gewichte', () => {
    const weak = fitLogistic(X, y, { l2: 0.001 });
    const strong = fitLogistic(X, y, { l2: 1 });
    expect(Math.abs(strong.weights[0])).toBeLessThan(Math.abs(weak.weights[0]));
  });

  it('Beiträge summieren sich mit dem Bias zum Logit', () => {
    const m = fitLogistic(X, y);
    const x = [0.3, 7, -1];
    const logit = contributions(m, x).reduce((a, b) => a + b, m.bias);
    expect(sigmoid(logit)).toBeCloseTo(predictProba(m, x), 12);
  });

  it('lernt ohne Signal nur die Grundrate', () => {
    const r = rng(1);
    const Xn = Array.from({ length: 1000 }, () => [r(), r()]);
    const yn = Xn.map(() => (r() < 0.7 ? 1 : 0));
    const m = fitLogistic(Xn, yn);
    expect(predictProba(m, [0.5, 0.5])).toBeCloseTo(0.7, 1);
  });
});
