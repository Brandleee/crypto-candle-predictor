import type { Timeframe } from '../config';

const nf = new Map<number, Intl.NumberFormat>();
function numberFormat(decimals: number): Intl.NumberFormat {
  let f = nf.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat('de-DE', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    nf.set(decimals, f);
  }
  return f;
}

export function priceDecimals(price: number): number {
  const p = Math.abs(price);
  if (p >= 10) return 2;
  if (p >= 1) return 3;
  if (p >= 0.1) return 4;
  if (p >= 0.001) return 5;
  return 8;
}

export function formatPrice(price: number | null | undefined): string {
  if (price == null || !Number.isFinite(price)) return '–';
  return numberFormat(priceDecimals(price)).format(price);
}

export function formatNumber(x: number, decimals = 2): string {
  return Number.isFinite(x) ? numberFormat(decimals).format(x) : '–';
}

export function formatPercent(x: number | null | undefined, decimals = 2, signed = false): string {
  if (x == null || !Number.isFinite(x)) return '–';
  const s = numberFormat(decimals).format(x);
  return `${signed && x > 0 ? '+' : ''}${s} %`;
}

export function formatCompact(x: number): string {
  return new Intl.NumberFormat('de-DE', { notation: 'compact', maximumFractionDigits: 1 }).format(x);
}

export function formatCandleTime(ms: number, interval: Timeframe): string {
  const d = new Date(ms);
  const time = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const date = d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  if (interval === '1d') return date;
  if (interval === '4h' || interval === '1h') return `${date} ${time}`;
  return time;
}
