/**
 * L2-regularisierte logistische Regression, trainiert mit Newton-Raphson (IRLS).
 * Features werden mit Mittelwert/Std. der *Trainings*daten standardisiert und
 * auf ±5 begrenzt, damit Ausreißer das Modell nicht dominieren.
 */

export interface LogisticModel {
  mean: number[];
  std: number[];
  weights: number[];
  bias: number;
}

export interface FitOptions {
  /** Regularisierungsstärke pro Trainingsbeispiel (λ = l2 · n). Standard 0,3 – per Walk-forward-Log-Loss gewählt. */
  l2?: number;
  maxIter?: number;
  tol?: number;
}

const CLIP = 5;
export const sigmoid = (z: number): number => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

export function standardize(x: number[], mean: number[], std: number[]): number[] {
  return x.map((v, j) => Math.max(-CLIP, Math.min(CLIP, (v - mean[j]) / std[j])));
}

export function fitLogistic(X: number[][], y: number[], opts: FitOptions = {}): LogisticModel {
  const n = X.length;
  const d = X[0]?.length ?? 0;
  if (n === 0) throw new Error('Keine Trainingsdaten');
  const { l2 = 0.3, maxIter = 30, tol = 1e-7 } = opts;
  const lambda = l2 * n;

  const mean = new Array(d).fill(0);
  const std = new Array(d).fill(0);
  for (const row of X) for (let j = 0; j < d; j++) mean[j] += row[j] / n;
  for (const row of X) for (let j = 0; j < d; j++) std[j] += (row[j] - mean[j]) ** 2 / n;
  for (let j = 0; j < d; j++) std[j] = Math.sqrt(std[j]) || 1;
  // Design-Matrix mit Bias-Spalte am Ende
  const Z = X.map((row) => [...standardize(row, mean, std), 1]);
  const p1 = y.reduce((a, b) => a + b, 0) / n;
  const theta = new Array(d + 1).fill(0);
  theta[d] = Math.log((p1 + 1e-6) / (1 - p1 + 1e-6));

  for (let iter = 0; iter < maxIter; iter++) {
    const grad = new Array(d + 1).fill(0);
    const H = Array.from({ length: d + 1 }, () => new Array(d + 1).fill(0));
    for (let i = 0; i < n; i++) {
      const z = Z[i];
      let s = 0;
      for (let j = 0; j <= d; j++) s += theta[j] * z[j];
      const p = sigmoid(s);
      const w = Math.max(p * (1 - p), 1e-9);
      const r = p - y[i];
      for (let j = 0; j <= d; j++) {
        grad[j] += r * z[j];
        const wz = w * z[j];
        for (let k = j; k <= d; k++) H[j][k] += wz * z[k];
      }
    }
    for (let j = 0; j <= d; j++) for (let k = 0; k < j; k++) H[j][k] = H[k][j];
    for (let j = 0; j < d; j++) {
      grad[j] += lambda * theta[j];
      H[j][j] += lambda; // Bias wird nicht regularisiert
    }
    H[d][d] += 1e-9;
    const step = solve(H, grad);
    let maxStep = 0;
    for (let j = 0; j <= d; j++) {
      theta[j] -= step[j];
      maxStep = Math.max(maxStep, Math.abs(step[j]));
    }
    if (maxStep < tol) break;
  }
  return { mean, std, weights: theta.slice(0, d), bias: theta[d] };
}

export function predictProba(model: LogisticModel, x: number[]): number {
  const z = standardize(x, model.mean, model.std);
  let s = model.bias;
  for (let j = 0; j < z.length; j++) s += model.weights[j] * z[j];
  return sigmoid(s);
}

/** Beitrag jedes Features zum Logit: wⱼ · zⱼ (positiv = spricht für grün). */
export function contributions(model: LogisticModel, x: number[]): number[] {
  const z = standardize(x, model.mean, model.std);
  return z.map((v, j) => v * model.weights[j]);
}

/** Löst A·x = b per Gauß-Elimination mit Spaltenpivotisierung (A ist klein, d ≈ 12). */
export function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let piv = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(M[r][col]) > Math.abs(M[piv][col])) piv = r;
    [M[col], M[piv]] = [M[piv], M[col]];
    const p = M[col][col] || 1e-12;
    for (let r = col + 1; r < n; r++) {
      const f = M[r][col] / p;
      if (f === 0) continue;
      for (let c = col; c <= n; c++) M[r][c] -= f * M[col][c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let c = r + 1; c < n; c++) s -= M[r][c] * x[c];
    x[r] = s / (M[r][r] || 1e-12);
  }
  return x;
}
