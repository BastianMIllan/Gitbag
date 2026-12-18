"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  PriceScaleMode,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { getCandles, TIMEFRAMES, type Candle, type Timeframe } from "./gecko";
import { ago, fmtPrice, fmtUsd } from "./fmt";

// Our own chart: candles from GeckoTerminal drawn with TradingView's free chart library, in the app's
// colors, with the all-time-high line and the dev's GitHub avatar on each candle where they claimed fees.

export type ClaimMark = { t: number; sol: number };

type Props = {
  pool: string;
  supply: number; // tokens in circulation, to turn price into market cap
  claims: ClaimMark[];
  dev?: { id: string; login: string } | null;
};

const UP = "#3fb950";
const DOWN = "#f85149";
const REFRESH_MS = 30_000;

type Legend = { o: number; h: number; l: number; c: number; v: number } | null;

// Range buttons under the chart (like TradingView's): each picks a sensible candle size and zooms to that span.
const RANGES: { label: string; tf: Timeframe; secs: number }[] = [
  { label: "1D", tf: "5m", secs: 86_400 },
  { label: "1W", tf: "1h", secs: 7 * 86_400 },
  { label: "1M", tf: "4h", secs: 30 * 86_400 },
  { label: "3M", tf: "1D", secs: 90 * 86_400 },
  { label: "1Y", tf: "1D", secs: 365 * 86_400 },
];

type Scale = "normal" | "log" | "pct";
const SCALE_MODE: Record<Scale, PriceScaleMode> = { normal: PriceScaleMode.Normal, log: PriceScaleMode.Logarithmic, pct: PriceScaleMode.Percentage };

/** Live clock with the viewer's UTC offset, like terminals show. */
function Clock() {
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!now) return null;
  const off = -now.getTimezoneOffset() / 60;
  return (
    <span className="cc-clock">
      {now.toLocaleTimeString("en-GB")} UTC{off === 0 ? "" : `${off > 0 ? "+" : "-"}${Math.abs(off)}`}
    </span>
  );
}

// Short claimed amount for the label next to a chart pin.
const amt = (sol: number) => `${sol >= 100 ? sol.toFixed(0) : sol >= 10 ? sol.toFixed(1) : sol.toFixed(2)} SOL`;

export default function CoinChart({ pool, supply, claims, dev }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const athRef = useRef<IPriceLine | null>(null);
  const [tf, setTf] = useState<Timeframe>("15m");
  const [mcap, setMcap] = useState(true);
  const [data, setData] = useState<Candle[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [legend, setLegend] = useState<Legend>(null);
  const [pins, setPins] = useState<{ x: number; y: number; n: number; sol: number; t: number; side?: "r" | "l" | "t" | ""; dx?: number }[]>([]);
  const [scale, setScale] = useState<Scale>("normal");
  const [range, setRangeLabel] = useState<string | null>(null);
  const pendingRange = useRef<number | null>(null);

  const k = mcap ? supply : 1;
  const fmt = mcap ? fmtUsd : fmtPrice;
  const fmtRef = useRef(fmt);
  fmtRef.current = fmt;

  // Create the chart once.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const chart = createChart(el, {
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#8b949e",
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: { vertLines: { color: "rgba(240,246,252,0.04)" }, horzLines: { color: "rgba(240,246,252,0.04)" } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.12, bottom: 0.22 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 6 },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: "rgba(139,148,158,.5)", labelBackgroundColor: "#30363d" },
        horzLine: { color: "rgba(139,148,158,.5)", labelBackgroundColor: "#30363d" },
      },
      localization: { priceFormatter: (p: number) => fmtRef.current(p) },
      // On a phone, an up/down swipe over the chart scrolls the page; sideways swipes and pinches still move the chart.
      handleScroll: { vertTouchDrag: false },
    });
    const candles = chart.addSeries(CandlestickSeries, {
      upColor: UP,
      downColor: DOWN,
      wickUpColor: UP,
      wickDownColor: DOWN,
      borderVisible: false,
      priceFormat: { type: "custom", formatter: (p: number) => fmtRef.current(p), minMove: 1e-12 },
    });
    const vol = chart.addSeries(HistogramSeries, { priceScaleId: "", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    vol.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    chartRef.current = chart;
    candleRef.current = candles;
    volRef.current = vol;
    return () => {
      chart.remove();
      chartRef.current = candleRef.current = volRef.current = athRef.current = null;
    };
  }, []);

  // Load candles for the chosen timeframe, and keep them fresh while the tab is open.
  useEffect(() => {
    let stop = false;
    setData(null);
    setFailed(false);
    const load = async () => {
      try {
        const c = await getCandles(pool, tf);
        if (!stop) setData(c);
      } catch {
        if (!stop) setFailed((f) => f || true);
      }
    };
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), REFRESH_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [pool, tf]);

  // Draw (and redraw when switching between price and market cap).
  const firstDraw = useRef(true);
  useEffect(() => {
    const candles = candleRef.current, vol = volRef.current, chart = chartRef.current;
    if (!candles || !vol || !chart || !data) return;
    candles.setData(data.map((c) => ({ time: c.time as UTCTimestamp, open: c.open * k, high: c.high * k, low: c.low * k, close: c.close * k })));
    vol.setData(data.map((c) => ({ time: c.time as UTCTimestamp, value: c.volume, color: c.close >= c.open ? "rgba(63,185,80,.35)" : "rgba(248,81,73,.35)" })));
    if (athRef.current) candles.removePriceLine(athRef.current);
    athRef.current = null;
    if (data.length) {
      const ath = Math.max(...data.map((c) => c.high)) * k;
      athRef.current = candles.createPriceLine({ price: ath, color: "#e3b341", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "ATH" });
      const lastC = data[data.length - 1];
      setLegend({ o: lastC.open * k, h: lastC.high * k, l: lastC.low * k, c: lastC.close * k, v: lastC.volume });
    }
    if (pendingRange.current && data.length) {
      const last = data[data.length - 1].time;
      chart.timeScale().setVisibleRange({ from: (last - pendingRange.current) as UTCTimestamp, to: last as UTCTimestamp });
      pendingRange.current = null;
      firstDraw.current = false;
    } else if (firstDraw.current && data.length) {
      // Start zoomed on the most recent ~120 candles, like terminals do.
      // Always ~120 slots wide, so a young coin with a few candles still gets normal-width bars.
      chart.timeScale().setVisibleLogicalRange({ from: data.length - 120, to: data.length + 4 });
      firstDraw.current = false;
    }
  }, [data, k]);
  useEffect(() => {
    firstDraw.current = true;
  }, [tf]);

  useEffect(() => {
    chartRef.current?.priceScale("right").applyOptions({ mode: SCALE_MODE[scale] });
  }, [scale]);

  const pickRange = (r: (typeof RANGES)[number]) => {
    setRangeLabel(r.label);
    const chart = chartRef.current;
    if (r.tf === tf && data?.length && chart) {
      const last = data[data.length - 1].time;
      chart.timeScale().setVisibleRange({ from: (last - r.secs) as UTCTimestamp, to: last as UTCTimestamp });
    } else {
      pendingRange.current = r.secs;
      setTf(r.tf);
    }
  };
  const pickTf = (x: Timeframe) => {
    setRangeLabel(null);
    setTf(x);
  };
  const autoFit = () => {
    const chart = chartRef.current;
    chart?.priceScale("right").applyOptions({ autoScale: true });
    if (chart && data?.length) chart.timeScale().setVisibleLogicalRange({ from: data.length - 120, to: data.length + 4 });
    setRangeLabel(null);
  };

  // OHLC readout follows the crosshair.
  useEffect(() => {
    const chart = chartRef.current, candles = candleRef.current;
    if (!chart || !candles) return;
    const onMove = (p: MouseEventParams<Time>) => {
      const bar = p.seriesData.get(candles) as { open: number; high: number; low: number; close: number } | undefined;
      const v = p.seriesData.get(volRef.current!) as { value: number } | undefined;
      if (bar) setLegend({ o: bar.open, h: bar.high, l: bar.low, c: bar.close, v: v?.value ?? 0 });
    };
    chart.subscribeCrosshairMove(onMove);
    return () => chart.unsubscribeCrosshairMove(onMove);
  }, []);

  // Claim avatars: group the dev's claims by candle and pin them just above that candle's high.
  const secs = TIMEFRAMES[tf].secs;
  const groups = useMemo(() => {
    if (!data?.length) return [];
    const first = data[0].time;
    const byBucket = new Map<number, { n: number; sol: number; t: number }>();
    for (const c of claims) {
      const b = Math.floor(c.t / secs) * secs;
      if (b < first) continue;
      const g = byBucket.get(b) ?? { n: 0, sol: 0, t: c.t };
      g.n++;
      g.sol += c.sol;
      g.t = Math.max(g.t, c.t);
      byBucket.set(b, g);
    }
    return [...byBucket].map(([bucket, g]) => ({ bucket, ...g }));
  }, [claims, data, secs]);

  useEffect(() => {
    const chart = chartRef.current, candles = candleRef.current;
    if (!chart || !candles || !data) return;
    const highs = new Map(data.map((c) => [c.time, c.high * k]));
    let raf = 0;
    const place = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const out: typeof pins = [];
        for (const g of groups) {
          // A claim can land between candles (no trades that minute): use the nearest candle at or before it.
          let t = g.bucket;
          while (!highs.has(t) && t > data[0].time) t -= secs;
          const x = chart.timeScale().timeToCoordinate(t as UTCTimestamp);
          const y = candles.priceToCoordinate(highs.get(t) ?? 0);
          if (x !== null && y !== null) out.push({ x, y, n: g.n, sol: g.sol, t: g.t });
        }
        // Place each amount label beside its bubble without covering another bubble or label: newest
        // claims pick first, trying right, then left, then above. A label that fits nowhere is left out
        // (hovering the bubble still shows the amount).
        type Box = [number, number, number, number];
        const hit = (a: Box, b: Box) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
        const edge = chart.timeScale().width();
        const taken: Box[] = out.map((p) => [p.x - 14, Math.max(4, p.y - 34) - 2, p.x + 14, Math.max(4, p.y - 34) + 30]);
        for (const p of [...out].sort((a, b) => b.t - a.t)) {
          const top = Math.max(4, p.y - 34), w = 6.2 * amt(p.sol).length + 12, mid = top + 13;
          const tries: [NonNullable<typeof p.side>, Box][] = [
            ["r", [p.x + 15 + (p.n > 1 ? 9 : 0), mid - 9, p.x + 15 + (p.n > 1 ? 9 : 0) + w, mid + 9]],
            ["l", [p.x - 17 - w, mid - 9, p.x - 17, mid + 9]],
          ];
          // Above the bubble, slid sideways if needed so it stays inside the plot.
          const tl = Math.min(Math.max(2, p.x - w / 2), edge - w - 2);
          tries.push(["t", [tl, top - 22, tl + w, top - 3]]);
          const ok = tries.find(([, b]) => b[0] >= 0 && b[2] <= edge && b[1] >= 0 && !taken.some((t) => hit(t, b)));
          p.side = ok ? ok[0] : "";
          p.dx = ok?.[0] === "t" ? tl - (p.x - w / 2) : 0;
          if (ok) taken.push(ok[1]);
        }
        setPins(out);
      });
    };
    place();
    chart.timeScale().subscribeVisibleLogicalRangeChange(place);
    chart.timeScale().subscribeSizeChange(place);
    const iv = setInterval(place, 1000); // price-axis zoom has no event; a cheap catch-up
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(iv);
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(place);
      chart.timeScale().unsubscribeSizeChange(place);
    };
  }, [groups, data, k, secs]);

  const up = legend ? legend.c >= legend.o : true;
  return (
    <div className="cc">
      <div className="cc-bar">
        <div className="cc-tfs" role="tablist" aria-label="Candle size">
          {(Object.keys(TIMEFRAMES) as Timeframe[]).map((x) => (
            <button key={x} role="tab" aria-selected={tf === x} className={tf === x ? "on" : ""} onClick={() => pickTf(x)}>{x}</button>
          ))}
        </div>
        <div className="cc-mode" role="tablist" aria-label="Show">
          <button role="tab" aria-selected={!mcap} className={!mcap ? "on" : ""} onClick={() => setMcap(false)}>Price</button>
          <button role="tab" aria-selected={mcap} className={mcap ? "on" : ""} onClick={() => setMcap(true)}>MCap</button>
        </div>
      </div>
      <div className="cc-plot">
        <div ref={box} className="cc-canvas" />
        {legend && (
          <div className="cc-legend">
            <span>O <b className={up ? "up" : "down"}>{fmt(legend.o)}</b></span>
            <span>H <b className={up ? "up" : "down"}>{fmt(legend.h)}</b></span>
            <span>L <b className={up ? "up" : "down"}>{fmt(legend.l)}</b></span>
            <span>C <b className={up ? "up" : "down"}>{fmt(legend.c)}</b></span>
            <span>Vol <b>{fmtUsd(legend.v)}</b></span>
          </div>
        )}
        {dev &&
          pins.map((p) => (
            <span
              key={`${p.x}-${p.t}`}
              className="cc-pin"
              style={{ left: p.x, top: Math.max(4, p.y - 34) }}
              data-tip={`${dev.login} claimed ${p.sol.toLocaleString("en", { maximumFractionDigits: 3 })} SOL${p.n > 1 ? ` in ${p.n} claims` : ""} · ${ago(p.t)} ago`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`https://avatars.githubusercontent.com/u/${dev.id}?s=48&v=4`} alt="" width={22} height={22} />
              {p.n > 1 && <i>{p.n}</i>}
              {p.side && <b className={`cc-pin-amt ${p.side}`} style={p.dx ? { marginLeft: p.dx } : undefined}>{amt(p.sol)}</b>}
            </span>
          ))}
        <span className="cc-src">Data: GeckoTerminal · ~30s delay</span>
        {!data && !failed && <div className="cc-msg">Loading chart…</div>}
        {failed && !data && <div className="cc-msg">The chart couldn&apos;t load right now. It will try again shortly.</div>}
        {data && data.length === 0 && <div className="cc-msg">No trades yet.</div>}
      </div>
      <div className="cc-foot">
        <div className="cc-ranges" role="group" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.label} className={range === r.label ? "on" : ""} onClick={() => pickRange(r)}>{r.label}</button>
          ))}
        </div>
        {dev && claims.length > 0 && <span className="cc-devkey"><i className="cc-dot" /> {dev.login}&apos;s fee claims</span>}
        <div className="cc-scale">
          <Clock />
          <button className={scale === "pct" ? "on" : ""} onClick={() => setScale(scale === "pct" ? "normal" : "pct")} data-tip="Percent change from the first candle in view">%</button>
          <button className={scale === "log" ? "on" : ""} onClick={() => setScale(scale === "log" ? "normal" : "log")} data-tip="Log scale">log</button>
          <button onClick={autoFit} data-tip="Fit the chart back to the latest candles">auto</button>
        </div>
      </div>
    </div>
  );
}
