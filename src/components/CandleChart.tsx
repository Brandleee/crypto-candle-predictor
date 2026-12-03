import { useEffect, useRef } from 'react';
import {
  ColorType,
  CrosshairMode,
  createChart,
  LineStyle,
  type IChartApi,
  type IPriceLine,
  type Logical,
  type ISeriesApi,
  type SeriesMarker,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { Timeframe } from '../config';
import type { Candle } from '../data/types';
import { priceDecimals } from '../utils/format';

export interface ChartMarker {
  openTime: number;
  kind: 'hit' | 'miss' | 'pending';
  text: string;
}

export interface ChartBand {
  /** openTime der Kerze, für die das Band gilt */
  openTime: number;
  band68: [number, number];
  band95: [number, number];
}

interface Props {
  candles: Candle[];
  /** Wechselt symbol oder interval, werden die Daten komplett neu gesetzt. */
  dataKey: string;
  interval: Timeframe;
  markers?: ChartMarker[];
  band?: ChartBand | null;
}

/** lightweight-charts arbeitet mit UTC-Sekunden; für lokale Zeit wird der Offset addiert. */
function toChartTime(ms: number): UTCTimestamp {
  const offsetMin = new Date(ms).getTimezoneOffset();
  return Math.floor(ms / 1000 - offsetMin * 60) as UTCTimestamp;
}

const GREEN = '#22c55e';
const RED = '#ef4444';

function toBar(c: Candle) {
  return { time: toChartTime(c.openTime), open: c.open, high: c.high, low: c.low, close: c.close };
}
function toVol(c: Candle) {
  return {
    time: toChartTime(c.openTime),
    value: c.volume,
    color: c.close >= c.open ? 'rgba(34,197,94,0.35)' : 'rgba(239,68,68,0.35)',
  };
}

export function CandleChart({ candles, dataKey, interval, markers, band }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const band68El = useRef<HTMLDivElement>(null);
  const band95El = useRef<HTMLDivElement>(null);
  const bandRef = useRef<ChartBand | null>(null);
  const priceLines = useRef<IPriceLine[]>([]);
  bandRef.current = band ?? null;
  const chart = useRef<IChartApi | null>(null);
  const candleSeries = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeries = useRef<ISeriesApi<'Histogram'> | null>(null);
  const rendered = useRef<{ key: string; firstOpen: number; length: number } | null>(null);

  // Chart einmalig anlegen
  useEffect(() => {
    if (!container.current) return;
    const c = createChart(container.current, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: 'transparent' },
        textColor: '#8b94a7',
        fontFamily: 'Inter, ui-sans-serif, system-ui, sans-serif',
      },
      grid: { vertLines: { color: 'rgba(35,43,59,0.6)' }, horzLines: { color: 'rgba(35,43,59,0.6)' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#232b3b' },
      timeScale: { borderColor: '#232b3b', timeVisible: true, secondsVisible: false, rightOffset: 10 },
    });
    candleSeries.current = c.addCandlestickSeries({
      upColor: GREEN,
      downColor: RED,
      borderUpColor: GREEN,
      borderDownColor: RED,
      wickUpColor: GREEN,
      wickDownColor: RED,
      // Auto-Skalierung so erweitern, dass das 95 %-Band sichtbar bleibt
      autoscaleInfoProvider: (original: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
        const res = original();
        const b = bandRef.current;
        if (!res || !b) return res;
        return {
          ...res,
          priceRange: {
            minValue: Math.min(res.priceRange.minValue, b.band95[0]),
            maxValue: Math.max(res.priceRange.maxValue, b.band95[1]),
          },
        };
      },
    });
    volumeSeries.current = c.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    c.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    c.priceScale('right').applyOptions({ scaleMargins: { top: 0.08, bottom: 0.22 } });
    chart.current = c;

    // Band-Overlay: Position jedes Frame aus den Chart-Koordinaten ableiten
    // (folgt so automatisch Zoom, Scroll, Resize und Skalenänderungen).
    let raf = 0;
    const place = (el: HTMLDivElement | null, range: [number, number] | undefined, x0: number, x1: number) => {
      if (!el) return;
      const s = candleSeries.current;
      const yTop = range && s ? s.priceToCoordinate(range[1]) : null;
      const yBot = range && s ? s.priceToCoordinate(range[0]) : null;
      if (yTop == null || yBot == null || x1 <= x0) {
        el.style.display = 'none';
        return;
      }
      el.style.display = 'block';
      el.style.transform = `translate(${x0}px, ${yTop}px)`;
      el.style.width = `${x1 - x0}px`;
      el.style.height = `${Math.max(1, yBot - yTop)}px`;
    };
    const frame = () => {
      const b = bandRef.current;
      const ts = c.timeScale();
      let x0 = 0;
      let x1 = 0;
      if (b) {
        const spacing = ts.options().barSpacing;
        let x: number | null = ts.timeToCoordinate(toChartTime(b.openTime));
        if (x == null && rendered.current) {
          // Zielkerze noch nicht im Datensatz: eine Kerze rechts der letzten
          const lastX = ts.logicalToCoordinate((rendered.current.length - 1) as Logical);
          x = lastX != null ? lastX + spacing : null;
        }
        if (x != null) {
          x0 = Math.max(0, x - Math.max(spacing * 0.6, 4));
          x1 = Math.min(ts.width(), x + Math.max(spacing * 8, 36));
        }
      }
      place(band95El.current, b?.band95, x0, x1);
      place(band68El.current, b?.band68, x0, x1);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      c.remove();
      chart.current = null;
      candleSeries.current = null;
      volumeSeries.current = null;
      rendered.current = null;
    };
  }, []);

  // Daten setzen bzw. live aktualisieren
  useEffect(() => {
    const cs = candleSeries.current;
    const vs = volumeSeries.current;
    if (!cs || !vs || candles.length === 0) return;
    const prev = rendered.current;
    const first = candles[0].openTime;
    const incremental =
      prev && prev.key === dataKey && candles.length - prev.length <= 1 && candles.length >= prev.length && first === prev.firstOpen;

    if (incremental) {
      // Bei neuer Kerze auch die vorherige final aktualisieren
      const from = Math.max(0, prev.length - 1);
      for (let i = from; i < candles.length; i++) {
        cs.update(toBar(candles[i]));
        vs.update(toVol(candles[i]));
      }
    } else {
      const last = candles[candles.length - 1].close;
      const decimals = priceDecimals(last);
      cs.applyOptions({ priceFormat: { type: 'price', precision: decimals, minMove: 10 ** -decimals } });
      cs.setData(candles.map(toBar));
      vs.setData(candles.map(toVol));
      if (!prev || prev.key !== dataKey) {
        chart.current?.timeScale().setVisibleLogicalRange({ from: candles.length - 120, to: candles.length + 10 });
      }
    }
    rendered.current = { key: dataKey, firstOpen: first, length: candles.length };
  }, [candles, dataKey]);

  // Marker für vergangene Prognosen
  useEffect(() => {
    const cs = candleSeries.current;
    if (!cs) return;
    const m: SeriesMarker<UTCTimestamp>[] = (markers ?? [])
      .filter((x) => candles.length && x.openTime >= candles[0].openTime)
      .sort((a, b) => a.openTime - b.openTime)
      .map((x) => ({
        time: toChartTime(x.openTime),
        position: 'aboveBar',
        shape: x.kind === 'pending' ? 'circle' : 'arrowDown',
        color: x.kind === 'hit' ? GREEN : x.kind === 'miss' ? RED : '#7c8cff',
        text: x.text,
        size: 0.6,
      }));
    cs.setMarkers(m);
  }, [markers, candles, dataKey]);

  // Gestrichelte Preislinien für das ±1σ-Band
  useEffect(() => {
    const cs = candleSeries.current;
    if (!cs) return;
    for (const l of priceLines.current) cs.removePriceLine(l);
    priceLines.current = [];
    if (!band) return;
    const opts = { color: 'rgba(124,140,255,0.8)', lineWidth: 1 as const, lineStyle: LineStyle.Dashed, axisLabelVisible: true };
    priceLines.current = [
      cs.createPriceLine({ ...opts, price: band.band68[1] }),
      cs.createPriceLine({ ...opts, price: band.band68[0] }),
    ];
  }, [band, dataKey]);

  useEffect(() => {
    chart.current?.applyOptions({ timeScale: { timeVisible: interval !== '1d' } });
  }, [interval]);

  return (
    <div className="chart-wrap">
      <div ref={container} className="chart" />
      <div ref={band95El} className="chart-band chart-band--95" title="95 %-Bereich der nächsten Kerze" />
      <div ref={band68El} className="chart-band chart-band--68" title="68 %-Bereich der nächsten Kerze" />
    </div>
  );
}
