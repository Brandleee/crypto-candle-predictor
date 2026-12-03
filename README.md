# Candle Predictor

Web-App mit Live-Kursen bekannter Kryptowährungen (BTC, ETH, SOL, BNB, XRP, ADA, DOGE gegen USDT). Für jede Coin schätzt sie:

- wie wahrscheinlich die **nächste Kerze grün oder rot** wird (logistische Regression),
- wie stark die nächste Kerze **schwanken** wird (GARCH(1,1), Fallback EWMA), samt 68 %/95 %-Bereich und Volatilitäts-Regime.

Alles läuft im Browser, ohne Backend und ohne API-Key.

> ⚠️ Statistisches Experiment, **keine Anlageberatung**. Die Richtung einzelner Kerzen ist nahezu zufällig; realistische Trefferquoten liegen um 50 %. Die App zeigt deshalb immer den Vergleich mit einer naiven Baseline.

## Online-Version

Jeder Push auf `main` wird automatisch getestet, gebaut und über GitHub Actions auf **GitHub Pages** veröffentlicht (`.github/workflows/deploy.yml`). Die Seite lädt die Kurse direkt im Browser von Binance; einen Server braucht es dafür nicht.

## Setup

Voraussetzung: Node.js ≥ 18.

```bash
npm install
```

```bash
npm run dev
```

Danach <http://localhost:5173> öffnen.

Weitere Befehle:

| Befehl | Zweck |
| --- | --- |
| `npm test` | Unit-Tests (Vitest): Indikatoren, Features, Regression, Walk-forward, Volatilität, Tracking, WebSocket-Reconnect |
| `npm run build` | Typecheck + Produktions-Build nach `dist/` |
| `npm run preview` | Produktions-Build lokal ansehen |

## Funktionen

- **Übersicht:** eine Karte pro Coin mit Preis, 24h-Veränderung, Sparkline (letzte 60 Kerzen), Richtungsprognose mit Farbbalken, Backtest vs. Baseline, Live-Trefferquote, erwarteter Schwankung und Regime.
- **Zeitrahmen:** 1m, 5m, 15m, 1h, 4h, 1d. **Alle 6 laufen gleichzeitig im Hintergrund**: Prognosen werden auf jedem Zeitrahmen erstellt und ausgewertet, auch wenn gerade ein anderer angezeigt wird. Der Wechsel ist deshalb sofort da.
- **Detailansicht (Klick auf eine Karte):** Candlestick-Chart (TradingView lightweight-charts) mit Volumen, live aktualisiert. Die erwartete Spanne der nächsten Kerze ist als halbtransparentes Band eingezeichnet (68 % kräftig, 95 % zart), dazu ±1σ-Preislinien und Pfeile für frühere Prognosen (grün = getroffen, rot = verfehlt). Daneben stehen die Feature-Beiträge, Backtest-Kennzahlen, Volatilitätsmodell und Kalibrierung. `Esc` schließt die Ansicht.
- **Verbindungsstatus:** „Live“, „Verbinde …“ oder „Verbindung unterbrochen – neuer Versuch in n s“, mit automatischem Reconnect.
- **Live-Tracking:** Jede Prognose wird im `localStorage` gespeichert und nach Kerzenschluss ausgewertet: Richtung getroffen? Schluss im 68 %/95 %-Band? Es gibt eine Übersicht pro Coin, eine Tabelle der letzten Prognosen und einen Reset-Knopf.

## Projektstruktur

```
src/
  config.ts              Coins, Zeitrahmen, Endpunkte  ← neue Coins hier eintragen
  data/
    binanceRest.ts       REST: /api/v3/klines, /api/v3/ticker/24hr (mit Host-Fallback)
    binanceSocket.ts     kombinierter WebSocket-Stream, Reconnect, Backoff, Watchdog
    candles.ts           Kerzen zusammenführen (Live-Updates, Lücken nach Reconnect)
    marketStore.ts       zentraler Marktzustand (Historie + Live), für React via useSyncExternalStore
    predictionLog.ts     Live-Tracking im localStorage
  model/
    indicators.ts        SMA, EMA, RSI (Wilder), MACD, Log-Returns
    features.ts          Feature-Berechnung und Datensatz (Features t → Farbe t+1)
    logistic.ts          logistische Regression (Newton-Raphson/IRLS, L2)
    walkForward.ts       Walk-forward-Backtest inkl. Baseline
    volatility.ts        GARCH(1,1), EWMA, Bänder, Kalibrierung, Regime
    predictor.ts         führt alles pro Coin/Zeitrahmen zusammen
    analysisStore.ts     rechnet bei jeder abgeschlossenen Kerze neu und protokolliert
  components/            UI (Karten, Chart, Panels, Tracking)
```

### Eine Coin hinzufügen

In `src/config.ts` eine Zeile ergänzen, zum Beispiel:

```ts
coin('LINK', 'Chainlink', '#2a5ada'),
```

Streams, Karten, Modell und Tracking ergeben sich daraus automatisch. Voraussetzung ist, dass das Paar `LINKUSDT` auf Binance existiert.

## Daten

- **Historie:** Beim Start lädt die App pro Coin 1000 Kerzen über `GET /api/v3/klines` (das Maximum pro Request). Bei Zeitrahmen unter 1h kommen 720 1h-Kerzen (30 Tage) als Referenz für das Volatilitäts-Regime dazu.
- **Live:** Pro Zeitrahmen eine kombinierte WebSocket-Verbindung `wss://stream.binance.com:9443/stream?streams=…` mit `<symbol>@kline_<tf>` (Kerzen) und `<symbol>@miniTicker` (Preis, 24h-Veränderung) für alle Coins, also 6 Verbindungen (`src/data/marketPool.ts`). Der angezeigte Zeitrahmen wird zuerst geladen. Der Status oben rechts zeigt, ob alle 6 live sind.
- **Robustheit:**
  - Nach einem Verbindungsabbruch verbindet sich die App automatisch neu, mit exponentiellem Backoff (1 s, 2 s, 4 s … max. 30 s).
  - Ein Watchdog trennt Verbindungen, die 20 s keine Daten liefern.
  - Die Events `online`/`offline` des Browsers werden berücksichtigt.
  - Nach jedem Reconnect lädt die App die letzten 100 Kerzen per REST nach, damit keine Lücken entstehen.
- **Fallback-Hosts:** Ist `api.binance.com` bzw. `stream.binance.com` nicht erreichbar (z. B. HTTP 451 in gesperrten Regionen), nutzt die App automatisch die offiziellen Market-Data-Spiegel `data-api.binance.vision` bzw. `data-stream.binance.vision` und merkt sich den funktionierenden Host.

## Das Richtungsmodell

**Ziel:** P(nächste Kerze grün) mit grün = Close > Open. Doji-Kerzen (Close = Open) haben keine Farbe und werden beim Training und bei der Trefferquote ausgelassen.

**Features** (aus Kerze *t*, nur Daten bis einschließlich *t*):

| Feature | Berechnung |
| --- | --- |
| Return 1 / 3 / 5 | ln(Close_t / Close_{t−k}) |
| RSI(14) | Wilder-RSI, skaliert auf (RSI − 50) / 50 |
| MACD-Histogramm | MACD(12, 26, 9) − Signal, in % des Kurses |
| Abstand EMA20 / EMA50 | Close / EMA − 1 |
| Relatives Volumen | ln(Volumen / Ø Volumen der letzten 20 Kerzen) |
| Körper | (Close − Open) / (High − Low), Vorzeichen = Farbe |
| Docht oben / unten | Dochtlänge / (High − Low) |

**Modell:** Logistische Regression `P(grün) = σ(b + Σ wⱼ·zⱼ)` auf standardisierten Features (z-Score mit Mittelwert und Standardabweichung *nur der Trainingsdaten*, begrenzt auf ±5).

- **Training:** Newton-Raphson (IRLS) mit L2-Regularisierung λ = 0,3 · n. Die Stärke wurde per Walk-forward-Log-Loss auf echten Daten gewählt; schwächere Regularisierung führte zu überkonfidenten Prognosen.
- **Erklärbarkeit:** In der Detailansicht sieht man den Beitrag `wⱼ·zⱼ` jedes Features zum Logit.

**Walk-forward-Backtest (kein Look-ahead):**

1. Die Beispiele (Features von Kerze *t* → Farbe von *t+1*) bleiben chronologisch sortiert.
2. Die erste Hälfte dient nur dem Training. Die zweite Hälfte wird in 20 Blöcke geteilt.
3. Für jeden Block wird das Modell neu trainiert, und zwar nur mit Beispielen, deren Label-Kerze *vor* der ersten Feature-Kerze des Blocks abgeschlossen war (wachsendes Fenster).
4. Die Standardisierung wird ebenfalls nur auf diesem Fenster geschätzt.
5. Die Tests prüfen das: Ändert man spätere Labels, bleiben frühere Prognosen identisch.

**Baseline:** Sie tippt immer die Farbe, die im jeweiligen Trainingsfenster häufiger war. Angezeigt werden Trefferquote, Baseline und der Vorsprung in Prozentpunkten (pp), dazu der Log-Loss (0,693 = Münzwurf).

**Live:** Bei jeder abgeschlossenen Kerze (Kline-Event mit `x: true`) wird das Modell auf allen abgeschlossenen Kerzen neu trainiert. Es prognostiziert die Kerze, die gerade begonnen hat. Das dauert rund 20–60 ms pro Coin.

## Die Volatilitätsprognose

Prognostiziert wird σ der Log-Rendite der nächsten Kerze, rₜ₊₁ = ln(Close_{t+1} / Close_t). Beide Modelle nutzen dieselbe Rekursion:

```
σ²ₜ₊₁ = ω + α · rₜ² + β · σ²ₜ
```

- **GARCH(1,1):** α und β werden per Gauß-Maximum-Likelihood geschätzt, erst mit einem Gitter, dann per Mustersuche. Dabei gilt Variance Targeting: ω = (1 − α − β) · mittleres r², und α + β < 0,998.
- **EWMA (Fallback):** RiskMetrics mit ω = 0, β = λ = 0,94, α = 1 − λ. Die App nutzt EWMA, wenn GARCH nicht sinnvoll konvergiert (Persistenz am Rand), zu wenige Daten vorliegen oder EWMA die Daten mindestens so gut erklärt.
- **Bänder:** um den letzten Schlusskurs P: 68 % = P · e^(±σ), 95 % = P · e^(±1,96σ). Angezeigt wird z. B. „±0,41 % (68 %-Bereich)“ und die Spanne in USDT.
- **Kalibrierung (Walk-forward):** Die Parameter werden in 10 Blöcken jeweils nur auf vergangenen Renditen geschätzt. Gezählt wird, wie oft der tatsächliche Schlusskurs im 68 %- bzw. 95 %-Band lag. Ideal sind ≈ 68 % bzw. 95 %. Krypto-Renditen haben fette Verteilungsenden, deshalb liegt das 68 %-Band oft *darüber* und das 95 %-Band leicht *darunter*. Genau das macht die Anzeige sichtbar.
- **Regime:** σ-Prognose geteilt durch das durchschnittliche σ der letzten 30 Tage:
  - *ruhig* unter dem 0,75-Fachen,
  - *normal* dazwischen,
  - *hoch* über dem 1,33-Fachen.

  Bei 1h/4h/1d stammt die Referenz aus den eigenen Kerzen. Bei 1m/5m/15m, deren 1000 Kerzen keine 30 Tage abdecken, wird das σ von 1h-Kerzen der letzten 30 Tage per √t auf den Zeitrahmen skaliert. Das ist eine Näherung, die z. B. Tageszeit-Effekte ignoriert.

## Live-Tracking

Bei jeder abgeschlossenen Kerze auf jedem Zeitrahmen wird eine Prognose gespeichert: Coin, Zeitrahmen, Zielkerze, P(grün), getippte Farbe und die Bänder.

- **Zähler** (`localStorage["ccp.tracking.totals.v1"]`): ausgewertet, Treffer, im 68 %/95 %-Band und Dojis pro Coin und Zeitrahmen, **unbegrenzt**. Darauf beruhen alle Quoten.
- **Detailliste** (`localStorage["ccp.predictions.v1"]`): die letzten 5000 Prognosen für Tabelle und Chart-Marker. Beim Kürzen fallen nur ausgewertete Einträge weg; offene (z. B. eine 1d-Prognose, die 24 h wartet) bleiben erhalten.

- **Eine Prognose pro Kerze:** Pro Zielkerze zählt die erste Prognose. Ein Reload überschreibt sie nicht.
- **Auswertung:** Sobald die Zielkerze geschlossen ist, wird der Ausgang eingetragen. Prognosen für andere Zeitrahmen werden ausgewertet, sobald man zu diesem Zeitrahmen wechselt (die Historie enthält die Kerzen).
- **Späte Prognosen:** Öffnet man die App mitten in einer Kerze, wird die Prognose für diese Kerze trotzdem gespeichert. Das Modell nutzt die laufende Kerze nicht, die Prognose bleibt also fair.

## Grenzen

- Die Richtung einzelner Kerzen ist kaum vorhersagbar. Vorsprünge von wenigen Prozentpunkten gegenüber der Baseline können bei ~475 Testkerzen reines Rauschen sein (Standardfehler ≈ 2,3 pp).
- Die Regularisierung wurde auf einer Stichprobe echter Daten gewählt. Das ist eine leichte Form von Data Snooping.
- Die Bänder nehmen eine Normalverteilung an. Für Extremereignisse sind sie zu schmal.
- Gebühren, Slippage und Spread werden nicht berücksichtigt; es gibt kein Handelssignal.
