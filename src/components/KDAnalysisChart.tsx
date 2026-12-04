import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  RefreshCw,
  ShieldAlert,
  Target,
  TrendingUp,
} from 'lucide-react';
import type { ColorConvention, HoldingPosition } from '../types/stock';
import { apiFetch } from '../utils/apiFetch';
import { formatCurrency } from '../utils/portfolioEngine';
import {
  type EnrichedBar,
  type KDBar,
  type KDInterval,
  type KDSignal,
  type KDWindow,
  type SignalFilterMode,
  type SwingTrade,
  computeClassicSignals,
  computeDragonTigerLevels,
  computeProSignals,
  enrichKdBars,
  getVisibleKdSlice,
} from '../utils/signalEngine';

interface KDAnalysisChartProps {
  holdings: HoldingPosition[];
  selectedSymbol: string | null;
  colorConvention: ColorConvention;
}

type ChartViewTab = 'TECHNICAL' | 'REWARD';

function formatVolumeText(vol: number, market: 'TW' | 'US'): string {
  if (!Number.isFinite(vol) || vol <= 0) return '0';
  if (market === 'TW') {
    const lots = vol / 1000;
    if (lots >= 10000) return `${(lots / 10000).toFixed(2)}萬張`;
    if (lots >= 100) return `${Math.round(lots).toLocaleString('en-US')}張`;
    return `${lots.toFixed(1)}張`;
  }
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(1)}K`;
  return `${Math.round(vol)}`;
}

function formatAxisVolume(vol: number, market: 'TW' | 'US'): string {
  if (!Number.isFinite(vol) || vol <= 0) return '0';
  if (market === 'TW') {
    const lots = vol / 1000;
    if (lots >= 10000) return `${(lots / 10000).toFixed(1)}萬`;
    return `${Math.round(lots)}`;
  }
  if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(1)}M`;
  if (vol >= 1_000) return `${(vol / 1_000).toFixed(0)}K`;
  return `${Math.round(vol)}`;
}

function buildThresholdAreaPaths(
  pts: Array<{ x: number; y: number }>,
  thresholdY: number,
  mode: 'above' | 'below'
): string[] {
  if (pts.length < 2) return [];
  const isInside = (y: number) =>
    mode === 'above' ? y < thresholdY : y > thresholdY;

  const paths: string[] = [];
  let currentPoly: Array<{ x: number; y: number }> = [];

  const flushPoly = () => {
    if (currentPoly.length >= 2) {
      const first = currentPoly[0];
      const last = currentPoly[currentPoly.length - 1];
      const d = [
        `M ${first.x.toFixed(1)} ${thresholdY.toFixed(1)}`,
        ...currentPoly.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
        `L ${last.x.toFixed(1)} ${thresholdY.toFixed(1)}`,
        'Z',
      ].join(' ');
      paths.push(d);
    }
    currentPoly = [];
  };

  for (let i = 0; i < pts.length; i++) {
    const curr = pts[i];
    const currIn = isInside(curr.y);

    if (i === 0) {
      if (currIn) currentPoly.push(curr);
      continue;
    }

    const prev = pts[i - 1];
    const prevIn = isInside(prev.y);

    if (prevIn !== currIn) {
      const dy = curr.y - prev.y;
      const t = Math.abs(dy) < 1e-6 ? 0.5 : (thresholdY - prev.y) / dy;
      const crossPt = {
        x: prev.x + t * (curr.x - prev.x),
        y: thresholdY,
      };
      if (!prevIn && currIn) {
        currentPoly = [crossPt, curr];
      } else {
        currentPoly.push(crossPt);
        flushPoly();
      }
    } else if (currIn) {
      currentPoly.push(curr);
    }
  }
  flushPoly();
  return paths;
}

export const KDAnalysisChart: React.FC<KDAnalysisChartProps> = ({
  holdings,
  selectedSymbol,
  colorConvention,
}) => {
  const [activeKey, setActiveKey] = useState<string>(() =>
    holdings[0] ? `${holdings[0].market}:${holdings[0].symbol}` : 'TW:00947'
  );
  const [viewTab, setViewTab] = useState<ChartViewTab>('TECHNICAL');
  const [interval, setInterval] = useState<KDInterval>('1d');
  const [windowSize, setWindowSize] = useState<KDWindow>('3M');
  const [signalMode, setSignalMode] = useState<SignalFilterMode>('PRO');
  const [showJLine, setShowJLine] = useState<boolean>(true);
  const [rawBars, setRawBars] = useState<KDBar[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const [pinnedDate, setPinnedDate] = useState<string | null>(null);

  useEffect(() => {
    if (selectedSymbol) {
      const match = holdings.find((h) => h.symbol === selectedSymbol);
      if (match) {
        setActiveKey(`${match.market}:${match.symbol}`);
      }
    } else if (
      holdings.length > 0 &&
      !holdings.some((h) => `${h.market}:${h.symbol}` === activeKey)
    ) {
      setActiveKey(`${holdings[0].market}:${holdings[0].symbol}`);
    }
  }, [selectedSymbol, holdings, activeKey]);

  const activeHolding = useMemo(() => {
    return (
      holdings.find((h) => `${h.market}:${h.symbol}` === activeKey) ??
      holdings[0] ??
      null
    );
  }, [holdings, activeKey]);

  const fetchKD = useCallback(async () => {
    const targetMarket = activeHolding?.market ?? 'TW';
    const targetSymbol = activeHolding?.symbol ?? '00947';

    setIsLoading(true);
    setErrorMsg(null);
    setScrubIndex(null);
    setPinnedDate(null);

    try {
      const res = await apiFetch(
        `/api/chart/kd?symbol=${encodeURIComponent(
          targetSymbol
        )}&market=${targetMarket}&interval=${interval}`
      );
      if (!res.ok) {
        setErrorMsg('無法取得歷史報價，請稍後再試');
        setRawBars([]);
        return;
      }
      const data = (await res.json()) as { bars?: KDBar[] };
      setRawBars(data.bars ?? []);
    } catch {
      setErrorMsg('連線失敗，無法載入 KD 指標');
      setRawBars([]);
    } finally {
      setIsLoading(false);
    }
  }, [activeHolding?.market, activeHolding?.symbol, interval]);

  useEffect(() => {
    void fetchKD();
  }, [fetchKD]);

  // Precompute MA5, MA20, VolMA5, and zero-lookahead rolling Dragon/Tiger levels across full history
  const bars = useMemo<EnrichedBar[]>(
    () => enrichKdBars(rawBars, interval),
    [rawBars, interval]
  );

  const visibleSlice = useMemo(
    () => getVisibleKdSlice(bars, interval, windowSize),
    [bars, interval, windowSize]
  );

  const { visibleBars, startIdx: visibleStartIdx } = visibleSlice;

  // Static window Dragon/Tiger levels (for KEY / ALL views + high/low badges)
  const dragonTigerLevels = useMemo(
    () => computeDragonTigerLevels(visibleBars),
    [visibleBars]
  );

  // Mode 1: Short-Term Trader Optimized Signals ('PRO')
  const proSignalsResult = useMemo(
    () => computeProSignals(bars, visibleBars, visibleStartIdx),
    [bars, visibleBars, visibleStartIdx]
  );

  // Mode 2 & 3: Classic Dragon-Tiger Crossover Signals ('KEY' / 'ALL')
  const classicSignals = useMemo<KDSignal[]>(
    () =>
      computeClassicSignals(
        bars,
        visibleBars,
        visibleStartIdx,
        dragonTigerLevels
      ),
    [bars, visibleBars, visibleStartIdx, dragonTigerLevels]
  );

  const visibleSignals = useMemo(() => {
    if (signalMode === 'PRO') return proSignalsResult.signals;
    if (signalMode === 'KEY') {
      return classicSignals.filter((s) => s.strength === 'KEY');
    }
    return classicSignals;
  }, [signalMode, proSignalsResult.signals, classicSignals]);

  const signalByVisibleIdx = useMemo(() => {
    const map = new Map<number, KDSignal>();
    for (const s of visibleSignals) {
      map.set(s.visibleIndex, s);
    }
    return map;
  }, [visibleSignals]);

  const swingAnalysis = useMemo(() => {
    if (visibleBars.length < 2) {
      return {
        swings: [] as SwingTrade[],
        compoundedPct: 0,
        buyHoldPct: 0,
        winRatePct: 0,
        avgReturnPct: 0,
        avgHoldingBars: 0,
      };
    }

    const swings: SwingTrade[] = [];
    let openBuy: KDSignal | null = null;

    for (const sig of visibleSignals) {
      if (sig.action === 'BUY' && openBuy === null) {
        if (signalMode !== 'ALL' || sig.tier !== 'WARNING') {
          openBuy = sig;
        }
      } else if (sig.action === 'SELL' && openBuy !== null) {
        if (signalMode !== 'ALL' || sig.tier !== 'WARNING') {
          const ret = ((sig.price - openBuy.price) / openBuy.price) * 100;
          swings.push({
            entryDate: openBuy.date,
            entryPrice: openBuy.price,
            entryTitle: openBuy.title,
            exitDate: sig.date,
            exitPrice: sig.price,
            exitTitle: sig.title,
            returnPct: ret,
            holdingBars: sig.visibleIndex - openBuy.visibleIndex,
            isOpen: false,
            stopPrice: openBuy.stopPrice,
          });
          openBuy = null;
        }
      }
    }

    if (openBuy !== null) {
      const latest = visibleBars[visibleBars.length - 1];
      const ret = ((latest.close - openBuy.price) / openBuy.price) * 100;
      swings.push({
        entryDate: openBuy.date,
        entryPrice: openBuy.price,
        entryTitle: openBuy.title,
        exitDate: null,
        exitPrice: latest.close,
        exitTitle: null,
        returnPct: ret,
        holdingBars: visibleBars.length - 1 - openBuy.visibleIndex,
        isOpen: true,
        stopPrice: openBuy.stopPrice,
      });
    }

    let compounded = 1;
    for (const s of swings) {
      compounded *= 1 + s.returnPct / 100;
    }
    const compoundedPct = (compounded - 1) * 100;
    const firstClose = visibleBars[0].close;
    const lastClose = visibleBars[visibleBars.length - 1].close;
    const buyHoldPct = firstClose > 0 ? ((lastClose - firstClose) / firstClose) * 100 : 0;

    const closed = swings.filter((s) => !s.isOpen);
    const statSet = closed.length > 0 ? closed : swings;
    const wins = statSet.filter((s) => s.returnPct > 0).length;
    const winRatePct = statSet.length > 0 ? (wins / statSet.length) * 100 : 0;
    const avgReturnPct =
      statSet.length > 0
        ? statSet.reduce((acc, s) => acc + s.returnPct, 0) / statSet.length
        : 0;
    const avgHoldingBars =
      statSet.length > 0
        ? statSet.reduce((acc, s) => acc + s.holdingBars, 0) / statSet.length
        : 0;

    return {
      swings,
      compoundedPct,
      buyHoldPct,
      winRatePct,
      avgReturnPct,
      avgHoldingBars,
    };
  }, [visibleBars, visibleSignals, signalMode]);

  const pinnedIndex = useMemo(() => {
    if (!pinnedDate) return null;
    const idx = visibleBars.findIndex((b) => b.date === pinnedDate);
    return idx >= 0 ? idx : null;
  }, [pinnedDate, visibleBars]);

  const effectiveIndex =
    scrubIndex !== null
      ? scrubIndex
      : pinnedIndex !== null
        ? pinnedIndex
        : visibleBars.length > 0
          ? visibleBars.length - 1
          : null;

  const activeBar =
    effectiveIndex !== null && visibleBars[effectiveIndex]
      ? visibleBars[effectiveIndex]
      : null;

  const activeBarSignal =
    effectiveIndex !== null ? signalByVisibleIdx.get(effectiveIndex) ?? null : null;

  const prevBar = useMemo(() => {
    if (effectiveIndex === null || effectiveIndex <= 0) return null;
    return visibleBars[effectiveIndex - 1] ?? null;
  }, [visibleBars, effectiveIndex]);

  const activeBarChange = useMemo(() => {
    if (!activeBar) return null;
    const refClose = prevBar ? prevBar.close : activeBar.open;
    const diff = activeBar.close - refClose;
    const pct = refClose > 0 ? (diff / refClose) * 100 : 0;
    return { diff, pct };
  }, [activeBar, prevBar]);

  const kdStatus = useMemo(() => {
    if (!activeBar) return null;
    const { k, d, close, rollingDragon, rollingTiger } = activeBar;

    let posLabel = k >= d ? '多方排列 (K ≥ D)' : '空方排列 (K < D)';
    let zone = activeBar.ma20Up ? '月線上彎多頭' : '月線下彎整理';
    let tone: 'bull' | 'bear' | 'neutral' = k >= d ? 'bull' : 'bear';

    const refD = dragonTigerLevels?.staticDragon ?? rollingDragon;
    const refT = dragonTigerLevels?.staticTiger ?? rollingTiger;

    if (close >= refD * 0.985) {
      zone = '龍線高檔壓力區';
    } else if (close <= refT * 1.015) {
      zone = '虎線低檔支撐區';
    }

    if (k >= 80 && d >= 80) {
      zone = `${zone} · 超買 (>80)`;
    } else if (k <= 20 && d <= 20) {
      zone = `${zone} · 超賣 (<20)`;
    }

    if (activeBarSignal) {
      posLabel = activeBarSignal.title;
      tone =
        activeBarSignal.tier === 'WARNING'
          ? 'neutral'
          : activeBarSignal.action === 'BUY'
            ? 'bull'
            : 'bear';
    }

    return { label: posLabel, zone, tone };
  }, [activeBar, activeBarSignal, signalMode, dragonTigerLevels]);

  const signalSummary = useMemo(() => {
    const buys = visibleSignals.filter(
      (s) => s.action === 'BUY' && s.tier !== 'WARNING'
    );
    const sells = visibleSignals.filter(
      (s) => s.action === 'SELL' && s.tier !== 'WARNING'
    );
    const pairedSells = sells.filter((s) => s.pairReturnPct !== null);
    const wins = pairedSells.filter((s) => (s.pairReturnPct ?? 0) > 0).length;
    const avgSwingPct =
      pairedSells.length > 0
        ? pairedSells.reduce((sum, s) => sum + (s.pairReturnPct ?? 0), 0) /
          pairedSells.length
        : null;

    return {
      buyCount: buys.length,
      sellCount: sells.length,
      pairedCount: pairedSells.length,
      winRatePct:
        pairedSells.length > 0 ? (wins / pairedSells.length) * 100 : null,
      avgSwingPct,
    };
  }, [visibleSignals]);

  // Unified 3-Panel SVG Geometry
  const svgW = 640;
  const padL = 28;
  const padR = 54;
  const plotW = svgW - padL - padR;

  const priceTop = 22;
  const priceH = 188;
  const dateRowY = priceTop + priceH + 16;

  const kdHeaderY = dateRowY + 22;
  const kdTop = kdHeaderY + 10;
  const kdH = 104;

  const volHeaderY = kdTop + kdH + 22;
  const volTop = volHeaderY + 10;
  const volH = 68;
  const svgH = volTop + volH + 12;

  const geometry = useMemo(() => {
    if (visibleBars.length === 0 || !dragonTigerLevels) return null;

    const { maxHigh, minLow, maxHighIdx, minLowIdx, dragonPrice, tigerPrice } =
      dragonTigerLevels;

    const avgCost = activeHolding?.avgCost ?? null;
    const openStop = signalMode === 'PRO' ? proSignalsResult.openStopPrice : null;

    let minP = minLow;
    let maxP = maxHigh;
    if (avgCost && avgCost > 0) {
      minP = Math.min(minP, avgCost);
      maxP = Math.max(maxP, avgCost);
    }
    if (openStop && openStop > 0) {
      minP = Math.min(minP, openStop);
    }
    if (minP === maxP) {
      minP *= 0.95;
      maxP *= 1.05;
    }
    const padP = (maxP - minP) * 0.17;
    minP -= padP;
    maxP += padP;

    const slotW = plotW / Math.max(1, visibleBars.length);
    const candleW = Math.max(2, Math.min(8, slotW * 0.62));
    const volBarW = Math.max(2, Math.min(8, slotW * 0.62));

    const getX = (i: number) =>
      visibleBars.length === 1
        ? padL + plotW / 2
        : padL + (i + 0.5) * slotW;

    const getPriceY = (p: number) =>
      priceTop + ((maxP - p) / (maxP - minP)) * priceH;

    const maxVol = Math.max(1, ...visibleBars.map((b) => b.volume));
    const getVolY = (v: number) =>
      volTop + volH - (Math.max(0, v) / maxVol) * volH;

    const minKdj = showJLine
      ? Math.min(0, ...visibleBars.map((b) => Math.min(b.k, b.d, b.j)))
      : 0;
    const maxKdj = showJLine
      ? Math.max(100, ...visibleBars.map((b) => Math.max(b.k, b.d, b.j)))
      : 100;
    const kdjMinBound = Math.max(-25, Math.floor(minKdj / 10) * 10);
    const kdjMaxBound = Math.min(125, Math.ceil(maxKdj / 10) * 10);

    const getKdjY = (val: number) => {
      const clamped = Math.max(kdjMinBound, Math.min(kdjMaxBound, val));
      return (
        kdTop +
        ((kdjMaxBound - clamped) / Math.max(1, kdjMaxBound - kdjMinBound)) * kdH
      );
    };

    const buildPath = (pts: Array<{ x: number; y: number }>) =>
      pts
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
        .join(' ');

    const candles = visibleBars.map((b, i) => {
      const x = getX(i);
      const yHigh = getPriceY(b.high);
      const yLow = getPriceY(b.low);
      const yOpen = getPriceY(b.open);
      const yClose = getPriceY(b.close);
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      const isBull = b.close >= b.open;
      const volY = getVolY(b.volume);

      return {
        x,
        yHigh,
        yLow,
        yClose,
        bodyTop,
        bodyH,
        isBull,
        volY,
        volH: Math.max(1, volTop + volH - volY),
      };
    });

    const ma5Path = buildPath(
      visibleBars.map((b, i) => ({ x: getX(i), y: getPriceY(b.ma5) }))
    );
    const ma20Path = buildPath(
      visibleBars.map((b, i) => ({ x: getX(i), y: getPriceY(b.ma20) }))
    );

    const kPts = visibleBars.map((b, i) => ({ x: getX(i), y: getKdjY(b.k) }));
    const dPts = visibleBars.map((b, i) => ({ x: getX(i), y: getKdjY(b.d) }));
    const jPts = visibleBars.map((b, i) => ({ x: getX(i), y: getKdjY(b.j) }));

    const y80 = getKdjY(80);
    const y50 = getKdjY(50);
    const y20 = getKdjY(20);

    const priceStep = (maxHigh - minLow) / 3;
    const priceTicks = [
      minLow + priceStep * 0.5,
      minLow + priceStep * 1.5,
      minLow + priceStep * 2.5,
    ].map((val) => ({
      val,
      y: getPriceY(val),
    }));

    return {
      candles,
      candleW,
      volBarW,
      ma5Path,
      ma20Path,
      kPts,
      dPts,
      jPts,
      kPath: buildPath(kPts),
      dPath: buildPath(dPts),
      jPath: buildPath(jPts),
      overboughtJPaths: buildThresholdAreaPaths(jPts, y80, 'above'),
      oversoldJPaths: buildThresholdAreaPaths(jPts, y20, 'below'),
      overboughtKPaths: buildThresholdAreaPaths(kPts, y80, 'above'),
      oversoldKPaths: buildThresholdAreaPaths(kPts, y20, 'below'),
      y80,
      y50,
      y20,
      maxVol,
      maxHigh,
      minLow,
      maxHighIdx,
      minLowIdx,
      dragonPrice,
      tigerPrice,
      dragonY: getPriceY(dragonPrice),
      tigerY: getPriceY(tigerPrice),
      avgCostY: avgCost && avgCost > 0 ? getPriceY(avgCost) : null,
      openStopPrice: openStop,
      openStopY: openStop && openStop > 0 ? getPriceY(openStop) : null,
      priceTicks,
    };
  }, [
    visibleBars,
    dragonTigerLevels,
    activeHolding?.avgCost,
    signalMode,
    showJLine,
    proSignalsResult.openStopPrice,
    plotW,
  ]);

  const signalMarkers = useMemo(() => {
    if (!geometry) return [];
    let lastBuyLabelX = -Infinity;
    let lastSellLabelX = -Infinity;

    return visibleSignals
      .map((sig) => {
        const candle = geometry.candles[sig.visibleIndex];
        const kPt = geometry.kPts[sig.visibleIndex];
        if (!candle || !kPt) return null;

        let showText = false;
        if (sig.action === 'BUY') {
          if (candle.x - lastBuyLabelX >= 36) {
            showText = true;
            lastBuyLabelX = candle.x;
          }
        } else {
          if (candle.x - lastSellLabelX >= 36) {
            showText = true;
            lastSellLabelX = candle.x;
          }
        }
        return { sig, candle, kPt, showText };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [geometry, visibleSignals]);

  const handleScrub = (clientX: number, rect: DOMRect) => {
    if (visibleBars.length === 0) return;
    const relX = ((clientX - rect.left) / rect.width) * svgW;
    const clamped = Math.max(padL, Math.min(padL + plotW, relX));
    const ratio = (clamped - padL) / plotW;
    const idx = Math.min(
      visibleBars.length - 1,
      Math.max(0, Math.floor(ratio * visibleBars.length))
    );
    setScrubIndex(idx);
  };

  const market = activeHolding?.market ?? 'TW';
  const currency = market === 'US' ? 'USD' : 'TWD';
  const isTwColor = colorConvention === 'TW';
  const bullHex = isTwColor ? '#E11D48' : '#059669';
  const bearHex = isTwColor ? '#059669' : '#E11D48';
  const stopHex = '#F59E0B';
  const warnHex = '#94A3B8';

  const bullColorClass = isTwColor
    ? 'text-rose-600 dark:text-rose-400'
    : 'text-emerald-600 dark:text-emerald-400';
  const bearColorClass = isTwColor
    ? 'text-emerald-600 dark:text-emerald-400'
    : 'text-rose-600 dark:text-rose-400';

  const bullSurfaceClass = isTwColor
    ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60'
    : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60';
  const bearSurfaceClass = isTwColor
    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60'
    : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60';

  if (holdings.length === 0) {
    return null;
  }

  return (
    <section
      id="kd-chart-section"
      className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4"
    >
      {/* Top Title + Primary 2-Tab Switch */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
            <Activity className="w-3.5 h-3.5" />
            <span>天龍地虎 · KDJ(9,3,3) 買賣點與量價分析</span>
            {activeHolding && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                  {activeHolding.symbol} {activeHolding.name}
                </span>
              </>
            )}
          </div>

          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewTab('TECHNICAL')}
              className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
                viewTab === 'TECHNICAL'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              天龍地虎 (技術KDJ)
            </button>
            <button
              type="button"
              onClick={() => setViewTab('REWARD')}
              className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold transition whitespace-nowrap ${
                viewTab === 'REWARD'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {interval === '1wk' ? '週KD報酬分析' : 'KD波段報酬分析'}
            </button>
          </div>
        </div>

        {/* Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {holdings.length > 1 && (
            <select
              aria-label="選擇 KD 分析標的"
              value={activeKey}
              onChange={(e) => setActiveKey(e.target.value)}
              className="min-h-[44px] sm:min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-xs font-semibold font-mono-num text-slate-900 dark:text-white focus:outline-none"
            >
              {holdings.map((h) => (
                <option key={`${h.market}:${h.symbol}`} value={`${h.market}:${h.symbol}`}>
                  {h.symbol} {h.name}
                </option>
              ))}
            </select>
          )}

          {/* Strategy Filter Mode: 短線操盤 / 龍虎關鍵 / 全部交叉 */}
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => {
                setSignalMode('PRO');
                setPinnedDate(null);
              }}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                signalMode === 'PRO'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              短線操盤
            </button>
            <button
              type="button"
              onClick={() => {
                setSignalMode('KEY');
                setPinnedDate(null);
              }}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                signalMode === 'KEY'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              龍虎關鍵
            </button>
            <button
              type="button"
              onClick={() => {
                setSignalMode('ALL');
                setPinnedDate(null);
              }}
              className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                signalMode === 'ALL'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              全部交叉
            </button>
          </div>

          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setInterval('1d')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                interval === '1d'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              日 KD
            </button>
            <button
              type="button"
              onClick={() => setInterval('1wk')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                interval === '1wk'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              週 KD
            </button>
          </div>

          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            {(['1M', '3M', '6M', '1Y'] as KDWindow[]).map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => {
                  setWindowSize(w);
                  setScrubIndex(null);
                  setPinnedDate(null);
                }}
                className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-medium font-mono-num transition whitespace-nowrap ${
                  windowSize === w
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {w}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowJLine((prev) => !prev)}
            aria-pressed={showJLine}
            className={`min-h-[34px] px-2.5 py-1 rounded-xl text-xs font-semibold transition whitespace-nowrap border ${
              showJLine
                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
            }`}
          >
            {showJLine ? 'J線：開' : 'J線：關'}
          </button>

          <button
            type="button"
            onClick={() => void fetchKD()}
            disabled={isLoading}
            aria-label="重新整理 KD 圖表"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* OHLC + MA5/MA20 + KDJ Readout Strip */}
      {activeBar && activeBarChange && kdStatus && (
        <div className="rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 px-3.5 py-2.5 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs sm:text-sm font-mono-num">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {activeBar.date}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              開{' '}
              <strong className="text-slate-900 dark:text-white">
                {activeBar.open.toFixed(2)}
              </strong>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              高{' '}
              <strong className={bullColorClass}>
                {activeBar.high.toFixed(2)}
              </strong>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              低{' '}
              <strong className={bearColorClass}>
                {activeBar.low.toFixed(2)}
              </strong>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              收{' '}
              <strong className="text-slate-900 dark:text-white">
                {activeBar.close.toFixed(2)}
              </strong>
            </span>
            <span
              className={`font-semibold ${
                activeBarChange.diff >= 0 ? bullColorClass : bearColorClass
              }`}
            >
              漲跌 {activeBarChange.diff >= 0 ? '+' : ''}
              {activeBarChange.diff.toFixed(2)} ({activeBarChange.pct >= 0 ? '+' : ''}
              {activeBarChange.pct.toFixed(2)}%)
            </span>
            <span className="text-pink-600 dark:text-pink-400 text-xs">
              MA5 {activeBar.ma5.toFixed(2)}
            </span>
            <span className="text-indigo-600 dark:text-indigo-400 text-xs">
              MA20 {activeBar.ma20.toFixed(2)}
              {activeBar.ma20Up ? '↑' : '↓'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono-num">
            <span className="font-semibold text-rose-600 dark:text-rose-400">
              K {activeBar.k.toFixed(2)}
              {prevBar ? (activeBar.k >= prevBar.k ? '▲' : '▼') : ''}
            </span>
            <span className="font-semibold text-sky-600 dark:text-sky-400">
              D {activeBar.d.toFixed(2)}
              {prevBar ? (activeBar.d >= prevBar.d ? '▲' : '▼') : ''}
            </span>
            {showJLine && (
              <span className="font-semibold text-amber-600 dark:text-amber-400">
                J {activeBar.j.toFixed(2)}
                {prevBar ? (activeBar.j >= prevBar.j ? '▲' : '▼') : ''}
              </span>
            )}
            <span
              className={`font-sans font-semibold ${
                kdStatus.tone === 'bull'
                  ? bullColorClass
                  : kdStatus.tone === 'bear'
                    ? bearColorClass
                    : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {activeBarSignal
                ? `${activeBarSignal.action === 'BUY' ? '▲' : '▼'} ${activeBarSignal.title}`
                : kdStatus.label}{' '}
              · {kdStatus.zone}
            </span>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {errorMsg ? (
        <div className="h-56 flex items-center justify-center text-sm text-rose-500">
          {errorMsg}
        </div>
      ) : viewTab === 'TECHNICAL' ? (
        geometry && visibleBars.length > 0 ? (
          <div className="select-none space-y-3">
            {/* Unified 3-Panel Synchronized SVG */}
            <svg
              viewBox={`0 0 ${svgW} ${svgH}`}
              className="w-full h-auto touch-pan-y cursor-crosshair overflow-visible"
              onMouseMove={(e) =>
                handleScrub(e.clientX, e.currentTarget.getBoundingClientRect())
              }
              onMouseLeave={() => setScrubIndex(null)}
              onTouchStart={(e) => {
                if (e.touches[0]) {
                  handleScrub(
                    e.touches[0].clientX,
                    e.currentTarget.getBoundingClientRect()
                  );
                }
              }}
              onTouchMove={(e) => {
                if (e.touches[0]) {
                  handleScrub(
                    e.touches[0].clientX,
                    e.currentTarget.getBoundingClientRect()
                  );
                }
              }}
              onTouchEnd={() => setScrubIndex(null)}
            >
              {/* Price Gridlines */}
              {geometry.priceTicks.map((t, i) => (
                <g key={i}>
                  <line
                    x1={padL}
                    x2={padL + plotW}
                    y1={t.y}
                    y2={t.y}
                    stroke="currentColor"
                    className="text-slate-100 dark:text-slate-800/80"
                    strokeWidth="1"
                  />
                  <text
                    x={padL + plotW + 6}
                    y={t.y + 4}
                    className="fill-slate-400 dark:fill-slate-500 text-[11px] font-mono-num"
                  >
                    {t.val.toFixed(1)}
                  </text>
                </g>
              ))}

              {/* 龍線 & 虎線: 保持與原圖一致的水平支撐壓力基準線 */}
              <line
                x1={padL}
                x2={padL + plotW}
                y1={geometry.dragonY}
                y2={geometry.dragonY}
                stroke="#0284C7"
                strokeWidth="1.25"
              />
              <line
                x1={padL}
                x2={padL + plotW}
                y1={geometry.tigerY}
                y2={geometry.tigerY}
                stroke="#D97706"
                strokeWidth="1.25"
              />
              {/* Subtle MA5 & MA20 in PRO mode */}
              {signalMode === 'PRO' && (
                <>
                  <path
                    d={geometry.ma5Path}
                    fill="none"
                    stroke="#EC4899"
                    strokeWidth="1"
                    strokeOpacity="0.55"
                  />
                  <path
                    d={geometry.ma20Path}
                    fill="none"
                    stroke="#6366F1"
                    strokeWidth="1.15"
                    strokeOpacity="0.55"
                  />
                </>
              )}

              {/* Left & Right Axis Badges for 龍 & 虎 */}
              <g>
                <circle cx={13} cy={geometry.dragonY} r="10" fill="#0284C7" />
                <text
                  x={13}
                  y={geometry.dragonY + 4}
                  textAnchor="middle"
                  fill="white"
                  className="text-[11px] font-bold"
                >
                  龍
                </text>
                <rect
                  x={padL + plotW + 3}
                  y={geometry.dragonY - 9}
                  width="48"
                  height="18"
                  rx="4"
                  fill="#0284C7"
                />
                <text
                  x={padL + plotW + 27}
                  y={geometry.dragonY + 4}
                  textAnchor="middle"
                  fill="white"
                  className="text-[11px] font-mono-num font-bold"
                >
                  {geometry.dragonPrice.toFixed(1)}
                </text>
              </g>

              <g>
                <circle cx={13} cy={geometry.tigerY} r="10" fill="#D97706" />
                <text
                  x={13}
                  y={geometry.tigerY + 4}
                  textAnchor="middle"
                  fill="white"
                  className="text-[11px] font-bold"
                >
                  虎
                </text>
                <rect
                  x={padL + plotW + 3}
                  y={geometry.tigerY - 9}
                  width="48"
                  height="18"
                  rx="4"
                  fill="#D97706"
                />
                <text
                  x={padL + plotW + 27}
                  y={geometry.tigerY + 4}
                  textAnchor="middle"
                  fill="white"
                  className="text-[11px] font-mono-num font-bold"
                >
                  {geometry.tigerPrice.toFixed(1)}
                </text>
              </g>

              {/* Active Open Trade Stop-Loss Reference Line (in PRO mode when holding a position) */}
              {geometry.openStopY !== null && geometry.openStopPrice !== null && (
                <g>
                  <line
                    x1={padL}
                    x2={padL + plotW}
                    y1={geometry.openStopY}
                    y2={geometry.openStopY}
                    stroke={stopHex}
                    strokeDasharray="2 3"
                    strokeWidth="1.25"
                  />
                  <text
                    x={padL + plotW - 4}
                    y={geometry.openStopY - 4}
                    textAnchor="end"
                    className="fill-amber-600 dark:fill-amber-400 text-[10px] font-mono-num font-semibold"
                  >
                    短線停損參考 {geometry.openStopPrice.toFixed(2)}
                  </text>
                </g>
              )}

              {/* User Holding Avg Cost Dashed Reference Line */}
              {geometry.avgCostY !== null &&
                geometry.avgCostY >= priceTop &&
                geometry.avgCostY <= priceTop + priceH && (
                  <g>
                    <line
                      x1={padL}
                      x2={padL + plotW}
                      y1={geometry.avgCostY}
                      y2={geometry.avgCostY}
                      stroke="#8B5CF6"
                      strokeDasharray="4 4"
                      strokeWidth="1.35"
                    />
                    <text
                      x={padL + 6}
                      y={
                        geometry.avgCostY - 5 < priceTop + 12
                          ? geometry.avgCostY + 12
                          : geometry.avgCostY - 5
                      }
                      className="fill-violet-600 dark:fill-violet-400 text-[11px] font-mono-num font-semibold"
                    >
                      持股均價 {activeHolding?.avgCost.toFixed(2)}
                    </text>
                  </g>
                )}

              {/* OHLC Candlesticks */}
              {geometry.candles.map((c, idx) => {
                const cColor = c.isBull ? bullHex : bearHex;
                return (
                  <g key={idx}>
                    <line
                      x1={c.x}
                      x2={c.x}
                      y1={c.yHigh}
                      y2={c.yLow}
                      stroke={cColor}
                      strokeWidth="1.3"
                    />
                    <rect
                      x={c.x - geometry.candleW / 2}
                      y={c.bodyTop}
                      width={geometry.candleW}
                      height={c.bodyH}
                      fill={cColor}
                      rx="0.5"
                    />
                  </g>
                );
              })}

              {/* 區間最高價 / 最低價標籤 */}
              {(() => {
                const hiCandle = geometry.candles[geometry.maxHighIdx];
                const loCandle = geometry.candles[geometry.minLowIdx];
                const hiOnLeft = hiCandle && hiCandle.x > padL + plotW * 0.72;
                const loOnLeft = loCandle && loCandle.x > padL + plotW * 0.72;

                return (
                  <g>
                    {hiCandle && (
                      <g>
                        <rect
                          x={hiOnLeft ? hiCandle.x - 58 : hiCandle.x + 6}
                          y={Math.max(2, hiCandle.yHigh - 10)}
                          width="52"
                          height="18"
                          rx="5"
                          fill={bullHex}
                        />
                        <text
                          x={hiOnLeft ? hiCandle.x - 32 : hiCandle.x + 32}
                          y={Math.max(2, hiCandle.yHigh - 10) + 12.5}
                          textAnchor="middle"
                          fill="white"
                          className="text-[11px] font-mono-num font-bold"
                        >
                          {geometry.maxHigh.toFixed(2)}
                        </text>
                      </g>
                    )}
                    {loCandle && (
                      <g>
                        <rect
                          x={loOnLeft ? loCandle.x - 58 : loCandle.x + 6}
                          y={Math.min(priceTop + priceH - 18, loCandle.yLow - 6)}
                          width="52"
                          height="18"
                          rx="5"
                          fill={bearHex}
                        />
                        <text
                          x={loOnLeft ? loCandle.x - 32 : loCandle.x + 32}
                          y={Math.min(priceTop + priceH - 18, loCandle.yLow - 6) + 12.5}
                          textAnchor="middle"
                          fill="white"
                          className="text-[11px] font-mono-num font-bold"
                        >
                          {geometry.minLow.toFixed(2)}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })()}

              {/* Buy / Sell Prompt Markers */}
              {signalMarkers.map(({ sig, candle, kPt, showText }) => {
                const isBuy = sig.action === 'BUY';
                const isWarn = sig.tier === 'WARNING';
                const isStop = sig.tier === 'STOP_LOSS';
                const color = isStop
                  ? stopHex
                  : isWarn
                    ? warnHex
                    : isBuy
                      ? bullHex
                      : bearHex;
                const isSelected = effectiveIndex === sig.visibleIndex;

                const markerY = isBuy
                  ? Math.min(priceTop + priceH - 4, candle.yLow + 10)
                  : Math.max(priceTop + 4, candle.yHigh - 10);
                const triPoints = isBuy
                  ? `${candle.x},${markerY - 6} ${candle.x - 5},${markerY + 3} ${candle.x + 5},${markerY + 3}`
                  : `${candle.x},${markerY + 6} ${candle.x - 5},${markerY - 3} ${candle.x + 5},${markerY - 3}`;

                return (
                  <g key={`${sig.action}-${sig.date}`}>
                    <line
                      x1={candle.x}
                      x2={candle.x}
                      y1={markerY}
                      y2={kPt.y}
                      stroke={color}
                      strokeOpacity={isSelected ? 0.65 : isWarn ? 0.1 : 0.24}
                      strokeDasharray="2 3"
                      strokeWidth={isSelected ? '1.5' : '1'}
                    />
                    <polygon
                      points={triPoints}
                      fill={color}
                      fillOpacity={isWarn ? 0.6 : 1}
                      stroke="white"
                      strokeWidth="0.75"
                    />
                    {(showText || isSelected) && (
                      <text
                        x={candle.x}
                        y={isBuy ? markerY + 14 : markerY - 8}
                        textAnchor="middle"
                        fill={color}
                        className="text-[11px] font-bold"
                      >
                        {sig.shortTag}
                      </text>
                    )}
                    <circle
                      cx={kPt.x}
                      cy={kPt.y}
                      r={sig.tier === 'RESONANCE' ? 5 : sig.strength === 'KEY' ? 4 : 3}
                      fill={color}
                      fillOpacity={isWarn ? 0.6 : 1}
                      stroke="white"
                      strokeWidth="1.25"
                    />
                  </g>
                );
              })}

              {/* Date X-Axis Ticks */}
              {[
                0,
                Math.floor((visibleBars.length - 1) / 2),
                visibleBars.length - 1,
              ]
                .filter((v, i, arr) => arr.indexOf(v) === i)
                .map((idx) => (
                  <text
                    key={idx}
                    x={geometry.candles[idx].x}
                    y={dateRowY}
                    textAnchor={
                      idx === 0
                        ? 'start'
                        : idx === visibleBars.length - 1
                          ? 'end'
                          : 'middle'
                    }
                    className="fill-slate-400 dark:fill-slate-500 text-[11px] font-mono-num"
                  >
                    {visibleBars[idx].date}
                  </text>
                ))}

              {/* PANEL 2: KDJ(9,3,3) (Moved directly under Price & Date axis) */}
              <text
                x={padL}
                y={kdHeaderY}
                className="text-[12px] font-mono-num font-bold"
              >
                <tspan fill="#E11D48">
                  K{activeBar ? activeBar.k.toFixed(2) : '--'}
                </tspan>
                <tspan dx="10" fill="#0284C7">
                  D{activeBar ? activeBar.d.toFixed(2) : '--'}
                </tspan>
                {showJLine && (
                  <tspan dx="10" fill="#CA8A04">
                    J{activeBar ? activeBar.j.toFixed(2) : '--'}
                  </tspan>
                )}
              </text>

              {[
                { y: geometry.y80, label: '80', dash: '3 3' },
                { y: geometry.y50, label: '50', dash: '2 4' },
                { y: geometry.y20, label: '20', dash: '3 3' },
              ].map((g) => (
                <g key={g.label}>
                  <line
                    x1={padL}
                    x2={padL + plotW}
                    y1={g.y}
                    y2={g.y}
                    stroke="currentColor"
                    className="text-slate-200 dark:text-slate-700"
                    strokeDasharray={g.dash}
                    strokeWidth="1"
                  />
                  <text
                    x={padL + plotW + 6}
                    y={g.y + 4}
                    className="fill-slate-400 dark:fill-slate-500 text-[11px] font-mono-num"
                  >
                    {g.label}
                  </text>
                </g>
              ))}

              {showJLine &&
                geometry.overboughtJPaths.map((d, i) => (
                  <path key={`obj-${i}`} d={d} fill="#E11D48" fillOpacity="0.32" />
                ))}
              {geometry.overboughtKPaths.map((d, i) => (
                <path key={`obk-${i}`} d={d} fill="#E11D48" fillOpacity="0.48" />
              ))}
              {showJLine &&
                geometry.oversoldJPaths.map((d, i) => (
                  <path key={`osj-${i}`} d={d} fill="#059669" fillOpacity="0.32" />
                ))}
              {geometry.oversoldKPaths.map((d, i) => (
                <path key={`osk-${i}`} d={d} fill="#059669" fillOpacity="0.48" />
              ))}

              {showJLine && (
                <path
                  d={geometry.jPath}
                  fill="none"
                  stroke="#CA8A04"
                  strokeWidth="1.5"
                  strokeLinejoin="round"
                />
              )}
              <path
                d={geometry.dPath}
                fill="none"
                stroke="#0284C7"
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
              <path
                d={geometry.kPath}
                fill="none"
                stroke="#E11D48"
                strokeWidth="1.9"
                strokeLinejoin="round"
              />

              {/* PANEL 3: Volume Histogram (Swapped to bottom) */}
              <text
                x={padL}
                y={volHeaderY}
                className="fill-slate-700 dark:fill-slate-200 text-[12px] font-semibold font-mono-num"
              >
                量 {activeBar ? formatVolumeText(activeBar.volume, market) : '--'}
                {activeBar && activeBar.volMa5 > 0
                  ? ` · 5日均量 ${formatVolumeText(activeBar.volMa5, market)}`
                  : ''}
              </text>

              <line
                x1={padL}
                x2={padL + plotW}
                y1={volTop}
                y2={volTop}
                stroke="currentColor"
                className="text-slate-100 dark:text-slate-800"
                strokeWidth="1"
              />
              <line
                x1={padL}
                x2={padL + plotW}
                y1={volTop + volH / 2}
                y2={volTop + volH / 2}
                stroke="currentColor"
                className="text-slate-100 dark:text-slate-800"
                strokeWidth="1"
              />
              <line
                x1={padL}
                x2={padL + plotW}
                y1={volTop + volH}
                y2={volTop + volH}
                stroke="currentColor"
                className="text-slate-200 dark:text-slate-700"
                strokeWidth="1"
              />

              <text
                x={padL + plotW + 6}
                y={volTop + 8}
                className="fill-slate-400 dark:fill-slate-500 text-[11px] font-mono-num"
              >
                {formatAxisVolume(geometry.maxVol, market)}
              </text>
              <text
                x={padL + plotW + 6}
                y={volTop + volH / 2 + 4}
                className="fill-slate-400 dark:fill-slate-500 text-[11px] font-mono-num"
              >
                {formatAxisVolume(geometry.maxVol / 2, market)}
              </text>
              <text
                x={padL + plotW + 6}
                y={volTop + volH}
                className="fill-slate-400 dark:fill-slate-500 text-[11px] font-mono-num"
              >
                0
              </text>

              {geometry.candles.map((c, idx) => (
                <rect
                  key={idx}
                  x={c.x - geometry.volBarW / 2}
                  y={c.volY}
                  width={geometry.volBarW}
                  height={c.volH}
                  fill={c.isBull ? bullHex : bearHex}
                  fillOpacity="0.88"
                />
              ))}

              {effectiveIndex !== null &&
                (() => {
                  const candle = geometry.candles[effectiveIndex];
                  const kPt = geometry.kPts[effectiveIndex];
                  const dPt = geometry.dPts[effectiveIndex];
                  const jPt = geometry.jPts[effectiveIndex];
                  if (!candle || !kPt || !dPt || !jPt) return null;
                  const showGuide = scrubIndex !== null || pinnedIndex !== null;

                  return (
                    <g>
                      {showGuide && (
                        <line
                          x1={candle.x}
                          x2={candle.x}
                          y1={priceTop}
                          y2={volTop + volH}
                          stroke="currentColor"
                          className="text-slate-400 dark:text-slate-500"
                          strokeDasharray="3 3"
                          strokeWidth="1"
                        />
                      )}
                      <circle
                        cx={kPt.x}
                        cy={kPt.y}
                        r="3.5"
                        fill="#E11D48"
                        stroke="white"
                        strokeWidth="1.25"
                      />
                      <circle
                        cx={dPt.x}
                        cy={dPt.y}
                        r="3.5"
                        fill="#0284C7"
                        stroke="white"
                        strokeWidth="1.25"
                      />
                      {showJLine && (
                        <circle
                          cx={jPt.x}
                          cy={jPt.y}
                          r="3.5"
                          fill="#CA8A04"
                          stroke="white"
                          strokeWidth="1.25"
                        />
                      )}
                    </g>
                  );
                })()}
            </svg>

            {/* Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-600 inline-block" />
                  龍 (高檔壓力)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
                  虎 (低檔支撐)
                </span>
                {signalMode === 'PRO' && (
                  <>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3.5 h-0.5 bg-pink-500 rounded-full" />
                      MA5
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3.5 h-0.5 bg-indigo-500 rounded-full" />
                      MA20
                    </span>
                  </>
                )}
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-rose-600 rounded-full" />
                  K9
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3.5 h-0.5 bg-sky-600 rounded-full" />
                  D9
                </span>
                {showJLine && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0.5 bg-yellow-600 rounded-full" />
                    J
                  </span>
                )}
                <span className={`inline-flex items-center gap-1 font-medium ${bullColorClass}`}>
                  <span aria-hidden="true">▲</span>
                  買點
                </span>
                <span className={`inline-flex items-center gap-1 font-medium ${bearColorClass}`}>
                  <span aria-hidden="true">▼</span>
                  賣點
                </span>
                {signalMode === 'PRO' && (
                  <span className="inline-flex items-center gap-1 font-medium text-amber-600 dark:text-amber-400">
                    <span aria-hidden="true">▼</span>
                    停損
                  </span>
                )}
                {activeHolding && (
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3.5 h-0.5 border-t-2 border-dashed border-violet-500" />
                    持股均價
                  </span>
                )}
              </div>
            </div>

            {/* Buy/Sell Signal Summary & Interactive Signal History */}
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <Target className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  <span>
                    {signalMode === 'PRO'
                      ? '短線操盤優化訊號明細'
                      : '龍虎 × KD 買賣點提示明細'}
                  </span>
                  <span className="font-normal text-slate-500 dark:text-slate-400 font-mono-num">
                    · 買點 {signalSummary.buyCount} 次 · 賣點 {signalSummary.sellCount} 次
                    {signalSummary.winRatePct !== null &&
                      ` · 波段勝率 ${signalSummary.winRatePct.toFixed(0)}% (${signalSummary.pairedCount}趟)`}
                    {signalSummary.avgSwingPct !== null &&
                      ` · 均報酬 ${signalSummary.avgSwingPct >= 0 ? '+' : ''}${signalSummary.avgSwingPct.toFixed(2)}%`}
                  </span>
                </div>
                {pinnedDate && (
                  <button
                    type="button"
                    onClick={() => setPinnedDate(null)}
                    className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    清除圖表鎖定 ({pinnedDate})
                  </button>
                )}
              </div>

              {visibleSignals.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {[...visibleSignals]
                    .reverse()
                    .slice(0, 8)
                    .map((sig) => {
                      const isBuy = sig.action === 'BUY';
                      const isWarn = sig.tier === 'WARNING';
                      const isStop = sig.tier === 'STOP_LOSS';
                      const isPinned = pinnedDate === sig.date;
                      return (
                        <button
                          key={`${sig.action}-${sig.date}`}
                          type="button"
                          onClick={() =>
                            setPinnedDate((prev) =>
                              prev === sig.date ? null : sig.date
                            )
                          }
                          className={`min-h-[44px] p-3 rounded-xl border text-left transition ${
                            isPinned
                              ? isStop
                                ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-400 ring-2 ring-offset-1 ring-slate-900 dark:ring-white'
                                : isWarn
                                  ? 'bg-slate-100 dark:bg-slate-800 border-slate-400 ring-2 ring-offset-1 ring-slate-900 dark:ring-white'
                                  : isBuy
                                    ? `${bullSurfaceClass} ring-2 ring-offset-1 ring-slate-900 dark:ring-white`
                                    : `${bearSurfaceClass} ring-2 ring-offset-1 ring-slate-900 dark:ring-white`
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100/80 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold ${
                                isStop
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : isWarn
                                    ? 'text-slate-500 dark:text-slate-400'
                                    : isBuy
                                      ? bullColorClass
                                      : bearColorClass
                              }`}
                            >
                              {isStop ? (
                                <ShieldAlert className="w-3.5 h-3.5" />
                              ) : isBuy ? (
                                <ArrowUpRight className="w-3.5 h-3.5" />
                              ) : (
                                <ArrowDownRight className="w-3.5 h-3.5" />
                              )}
                              {sig.title}
                            </span>
                            <span className="text-[11px] font-mono-num text-slate-400 dark:text-slate-500">
                              {sig.date.slice(5)}
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-baseline justify-between gap-2 font-mono-num">
                            <span className="text-sm font-bold text-slate-900 dark:text-white">
                              {formatCurrency(sig.price, currency, { decimals: 2 })}
                            </span>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              {showJLine
                                ? `K ${sig.k.toFixed(1)} · J ${sig.j.toFixed(1)}`
                                : `K ${sig.k.toFixed(1)} · D ${sig.d.toFixed(1)}`}
                            </span>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {sig.reason}
                          </div>
                          {sig.pairReturnPct !== null && !isWarn && (
                            <div
                              className={`mt-1 text-[11px] font-mono-num font-medium ${
                                sig.pairReturnPct >= 0
                                  ? bullColorClass
                                  : bearColorClass
                              }`}
                            >
                              波段報酬{' '}
                              {sig.pairReturnPct >= 0 ? '+' : ''}
                              {sig.pairReturnPct.toFixed(2)}%
                            </div>
                          )}
                        </button>
                      );
                    })}
                </div>
              ) : (
                <div className="text-xs text-slate-400 dark:text-slate-500 py-2">
                  此區間暫無符合條件的訊號，可切換「龍虎關鍵／全部交叉」或放大時間範圍（6M / 1Y）檢視。
                </div>
              )}

              <p className="text-[11px] text-slate-400 dark:text-slate-500">
                {signalMode === 'PRO'
                  ? '短線操盤模式：圖面保持與原版一致之水平龍虎支撐壓力線；訊號引擎在無未來函數條件下，結合 MA5 右側站回確認、MA20 趨勢濾網、5日均量(≥75%)／高檔爆量(>1.5倍)控盤、K>75 鈍化保護與近3日結構停損(R:R≥1.0~1.2)。'
                  : '「龍虎關鍵」依區間龍虎線共振過濾；可切換「短線操盤」啟用均線確認、量價過濾與固定停損機制。'}
              </p>
            </div>
          </div>
        ) : (
          <div className="h-56 flex items-center justify-center text-sm text-slate-400 dark:text-slate-500">
            {isLoading ? '正在取得最新 K 線與量價資料...' : '尚無 KD 資料'}
          </div>
        )
      ) : (
        /* TAB 2: KD 波段報酬分析 */
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {signalMode === 'PRO'
                  ? '短線操盤累積報酬'
                  : signalMode === 'KEY'
                    ? '龍虎濾網波段報酬'
                    : 'KD 波段累積報酬'}
              </div>
              <div
                className={`mt-1 text-lg font-bold font-mono-num ${
                  swingAnalysis.compoundedPct >= 0
                    ? bullColorClass
                    : bearColorClass
                }`}
              >
                {swingAnalysis.compoundedPct >= 0 ? '+' : ''}
                {swingAnalysis.compoundedPct.toFixed(2)}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                同期買進持有報酬
              </div>
              <div
                className={`mt-1 text-lg font-bold font-mono-num ${
                  swingAnalysis.buyHoldPct >= 0 ? bullColorClass : bearColorClass
                }`}
              >
                {swingAnalysis.buyHoldPct >= 0 ? '+' : ''}
                {swingAnalysis.buyHoldPct.toFixed(2)}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                波段勝率 ({swingAnalysis.swings.length} 趟)
              </div>
              <div className="mt-1 text-lg font-bold font-mono-num text-slate-900 dark:text-white">
                {swingAnalysis.winRatePct.toFixed(0)}%
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                單趟平均報酬 / 期數
              </div>
              <div className="mt-1 text-lg font-bold font-mono-num text-slate-900 dark:text-white">
                {swingAnalysis.avgReturnPct >= 0 ? '+' : ''}
                {swingAnalysis.avgReturnPct.toFixed(2)}%
                <span className="text-xs font-normal text-slate-400 ml-1">
                  · {swingAnalysis.avgHoldingBars.toFixed(0)}
                  {interval === '1wk' ? '週' : '日'}
                </span>
              </div>
            </div>
          </div>

          {swingAnalysis.swings.length > 0 ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <TrendingUp className="w-3.5 h-3.5 text-slate-500" />
                <span>各波段「買點進場 → 賣點／停損出場」報酬明細</span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                {[...swingAnalysis.swings].reverse().map((s, idx) => {
                  const isGain = s.returnPct >= 0;
                  const maxAbs = Math.max(
                    1,
                    ...swingAnalysis.swings.map((x) => Math.abs(x.returnPct))
                  );
                  const barPct = Math.max(
                    8,
                    Math.min(100, (Math.abs(s.returnPct) / maxAbs) * 100)
                  );
                  return (
                    <div
                      key={`${s.entryDate}-${idx}`}
                      className="p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white dark:bg-slate-900"
                    >
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono-num">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {s.entryDate} ({s.entryPrice.toFixed(2)})
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 font-sans">
                          {s.entryTitle}
                        </span>
                        <span className="text-slate-400">→</span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {s.isOpen
                            ? `持有中 (${s.exitPrice.toFixed(2)}${
                                s.stopPrice ? ` · 停損 ${s.stopPrice.toFixed(2)}` : ''
                              })`
                            : `${s.exitDate} (${s.exitPrice.toFixed(2)})`}
                        </span>
                        {s.exitTitle && (
                          <span className="text-slate-500 dark:text-slate-400 font-sans">
                            {s.exitTitle}
                          </span>
                        )}
                        <span className="text-slate-400">
                          · {s.holdingBars}
                          {interval === '1wk' ? '週' : '日'}
                        </span>
                      </div>

                      <div className="flex items-center gap-3 sm:w-56 shrink-0">
                        <div className="flex-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${barPct}%`,
                              backgroundColor: isGain ? bullHex : bearHex,
                            }}
                          />
                        </div>
                        <span
                          className={`w-16 text-right text-xs font-bold font-mono-num ${
                            isGain ? bullColorClass : bearColorClass
                          }`}
                        >
                          {isGain ? '+' : ''}
                          {s.returnPct.toFixed(2)}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="h-36 flex items-center justify-center text-sm text-slate-400">
              此區間尚無完整波段紀錄，可切換「龍虎關鍵／全部交叉」或放大時間範圍（6M / 1Y）檢視。
            </div>
          )}

          <p className="text-[11px] text-slate-400 dark:text-slate-500">
            波段回測依所選策略模式模擬（未含手續費與證交稅），僅供技術分析參考，不構成任何投資建議。
          </p>
        </div>
      )}
    </section>
  );
};
