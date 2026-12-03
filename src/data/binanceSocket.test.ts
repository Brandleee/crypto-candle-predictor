import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BinanceStream, buildStreamNames, parseMiniTicker } from './binanceSocket';
import type { ConnectionStatus } from './types';

class FakeWS {
  static instances: FakeWS[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  closed = false;
  constructor(public url: string) {
    FakeWS.instances.push(this);
  }
  close() {
    this.closed = true;
  }
}

describe('BinanceStream', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    FakeWS.instances = [];
  });
  afterEach(() => vi.useRealTimers());

  let run = 0;
  // eigene Host-Namen pro Test, da sich der Stream den zuletzt funktionierenden Host merkt
  const setup = () => {
    run++;
    const statuses: ConnectionStatus[] = [];
    const klines: unknown[] = [];
    const onReconnected = vi.fn();
    const stream = new BinanceStream(
      ['btcusdt@kline_1m'],
      { onKline: (_s, k) => klines.push(k), onTicker: () => {}, onStatus: (s) => statuses.push(s), onReconnected },
      { hosts: [`wss://a${run}`, `wss://b${run}`], watchdogMs: 10_000, WebSocketImpl: FakeWS as unknown as typeof WebSocket },
    );
    return { stream, statuses, klines, onReconnected };
  };

  it('baut kombinierte Stream-URLs', () => {
    expect(buildStreamNames(['BTCUSDT'], '5m')).toEqual(['btcusdt@kline_5m', 'btcusdt@miniTicker']);
    const { stream } = setup();
    stream.start();
    expect(FakeWS.instances[0].url).toBe(`wss://a${run}/stream?streams=btcusdt@kline_1m`);
  });

  it('wechselt den Host, wenn die Verbindung nie zustande kommt, und merkt ihn sich', () => {
    const { stream, statuses } = setup();
    stream.start();
    FakeWS.instances[0].onclose!();
    expect(statuses.at(-1)!.state).toBe('connecting'); // noch nie verbunden → kein "unterbrochen"
    vi.advanceTimersByTime(300);
    expect(FakeWS.instances[1].url.startsWith('wss://b')).toBe(true);
    FakeWS.instances[1].onopen!();
    expect(statuses.at(-1)!.state).toBe('open');
    stream.stop();
    // ein neuer Stream mit denselben Hosts startet direkt beim funktionierenden Host
    const again = new BinanceStream(['x'], { onKline() {}, onTicker() {}, onStatus() {} }, {
      hosts: [`wss://a${run}`, `wss://b${run}`],
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
    });
    again.start();
    expect(FakeWS.instances[2].url.startsWith('wss://b')).toBe(true);
    again.stop();
  });

  it('verbindet nach Abbruch neu und meldet onReconnected', () => {
    const { stream, klines, onReconnected } = setup();
    stream.start();
    const ws = FakeWS.instances[0];
    ws.onopen!();
    ws.onmessage!({ data: JSON.stringify({ stream: 'x', data: { e: 'kline', s: 'BTCUSDT', k: { t: 0, T: 59_999, o: '1', h: '2', l: '0.5', c: '1.5', v: '3', x: true } } }) });
    expect(klines).toHaveLength(1);
    ws.onclose!();
    vi.advanceTimersByTime(2_000);
    expect(FakeWS.instances).toHaveLength(2);
    expect(FakeWS.instances[1].url.startsWith('wss://a')).toBe(true); // gleicher Host, er hat ja funktioniert
    FakeWS.instances[1].onopen!();
    expect(onReconnected).toHaveBeenCalledTimes(1);
  });

  it('Watchdog erkennt stille Verbindungen', () => {
    const { stream, statuses } = setup();
    stream.start();
    FakeWS.instances[0].onopen!();
    vi.advanceTimersByTime(15_000);
    expect(FakeWS.instances[0].closed).toBe(true);
    expect(statuses.some((s) => s.state === 'reconnecting')).toBe(true);
  });

  it('stop() beendet ohne weitere Versuche', () => {
    const { stream } = setup();
    stream.start();
    stream.stop();
    vi.advanceTimersByTime(60_000);
    expect(FakeWS.instances).toHaveLength(1);
  });

  it('berechnet die 24h-Veränderung aus dem Mini-Ticker', () => {
    const t = parseMiniTicker({ e: '24hrMiniTicker', s: 'X', c: '110', o: '100', h: '0', l: '0', q: '0' });
    expect(t.changePercent).toBeCloseTo(10);
  });
});
