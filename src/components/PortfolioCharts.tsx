import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, PieChart, TrendingUp, BarChart3 } from 'lucide-react';
import type { ColorConvention, HoldingPosition, TimelinePoint } from '../types/stock';
import { formatCurrency, formatPercent } from '../utils/portfolioEngine';
import { getPnlStyle } from '../utils/themeColors';
import { KDAnalysisChart } from './KDAnalysisChart';

interface PortfolioChartsProps {
  timeline: TimelinePoint[];
  holdings: HoldingPosition[];
  colorConvention: ColorConvention;
  totalMarketValueTwd: number;
  selectedSymbol: string | null;
  onSelectSymbol: (symbol: string | null) => void;
}

type TimeRange = '1M' | '3M' | '6M' | 'YTD' | 'ALL';
type ChartMode = 'PNL' | 'VALUE';
type AllocationMode = 'HOLDING' | 'MARKET';

const CHART_COLORS = [
  '#0F172A',
  '#0284C7',
  '#059669',
  '#D97706',
  '#7C3AED',
  '#E11D48',
  '#0D9488',
  '#4F46E5',
];

const CHART_COLORS_DARK = [
  '#F8FAFC',
  '#38BDF8',
  '#34D399',
  '#FBBF24',
  '#A78BFA',
  '#FB7185',
  '#2DD4BF',
  '#818CF8',
];

export const PortfolioCharts: React.FC<PortfolioChartsProps> = ({
  timeline,
  holdings,
  colorConvention,
  totalMarketValueTwd,
  selectedSymbol,
  onSelectSymbol,
}) => {
  const [range, setRange] = useState<TimeRange>('ALL');
  const [chartMode, setChartMode] = useState<ChartMode>('PNL');
  const [allocMode, setAllocMode] = useState<AllocationMode>('HOLDING');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [hoveredSlice, setHoveredSlice] = useState<string | null>(null);

  const filteredTimeline = useMemo(() => {
    if (timeline.length === 0) return [];
    if (range === 'ALL') return timeline;

    const latestDate = new Date(timeline[timeline.length - 1].date);
    const cutoff = new Date(latestDate);
    if (range === '1M') cutoff.setMonth(cutoff.getMonth() - 1);
    else if (range === '3M') cutoff.setMonth(cutoff.getMonth() - 3);
    else if (range === '6M') cutoff.setMonth(cutoff.getMonth() - 6);
    else if (range === 'YTD') cutoff.setMonth(0, 1);

    const cutoffStr = cutoff.toISOString().slice(0, 10);
    const filtered = timeline.filter((pt) => pt.date >= cutoffStr);
    return filtered.length >= 2 ? filtered : timeline.slice(-Math.min(2, timeline.length));
  }, [timeline, range]);

  const activePoint =
    activeIndex !== null && filteredTimeline[activeIndex]
      ? filteredTimeline[activeIndex]
      : filteredTimeline[filteredTimeline.length - 1] ?? null;

  // SVG Geometry for Area/Line Chart
  const svgWidth = 720;
  const svgHeight = 230;
  const padLeft = 12;
  const padRight = 12;
  const padTop = 18;
  const padBottom = 28;
  const plotW = svgWidth - padLeft - padRight;
  const plotH = svgHeight - padTop - padBottom;

  const chartGeometry = useMemo(() => {
    if (filteredTimeline.length === 0) return null;

    const values = filteredTimeline.map((pt) =>
      chartMode === 'PNL' ? pt.totalPnlTwd : pt.marketValueTwd
    );
    const costValues = filteredTimeline.map((pt) => pt.investedCapitalTwd);
    const allNums =
      chartMode === 'VALUE' ? [...values, ...costValues] : [...values, 0];

    let minV = Math.min(...allNums);
    let maxV = Math.max(...allNums);
    if (minV === maxV) {
      minV -= 1000;
      maxV += 1000;
    }
    const padding = (maxV - minV) * 0.14;
    minV -= padding;
    maxV += padding;

    const getX = (idx: number) =>
      filteredTimeline.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (filteredTimeline.length - 1)) * plotW;

    const getY = (val: number) =>
      padTop + ((maxV - val) / (maxV - minV)) * plotH;

    const primaryPoints = filteredTimeline.map((pt, i) => ({
      x: getX(i),
      y: getY(chartMode === 'PNL' ? pt.totalPnlTwd : pt.marketValueTwd),
      val: chartMode === 'PNL' ? pt.totalPnlTwd : pt.marketValueTwd,
      pt,
    }));

    const costPoints = filteredTimeline.map((pt, i) => ({
      x: getX(i),
      y: getY(pt.investedCapitalTwd),
      val: pt.investedCapitalTwd,
    }));

    const buildLinePath = (pts: { x: number; y: number }[]) => {
      if (pts.length === 0) return '';
      if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
      let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
      for (let i = 1; i < pts.length; i++) {
        const prev = pts[i - 1];
        const curr = pts[i];
        const cx = (prev.x + curr.x) / 2;
        d += ` C ${cx.toFixed(1)} ${prev.y.toFixed(1)}, ${cx.toFixed(1)} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
      }
      return d;
    };

    const linePath = buildLinePath(primaryPoints);
    const baselineY = chartMode === 'PNL' ? getY(0) : padTop + plotH;
    const areaPath =
      primaryPoints.length > 0
        ? `${linePath} L ${primaryPoints[primaryPoints.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${primaryPoints[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
        : '';

    const costPath = buildLinePath(costPoints);

    return {
      primaryPoints,
      costPoints,
      linePath,
      areaPath,
      costPath,
      zeroY: getY(0),
      minV,
      maxV,
    };
  }, [filteredTimeline, chartMode, plotW, plotH]);

  const handlePointerScrub = (clientX: number, rect: DOMRect) => {
    if (filteredTimeline.length === 0) return;
    const relX = ((clientX - rect.left) / rect.width) * svgWidth;
    const clamped = Math.max(padLeft, Math.min(padLeft + plotW, relX));
    const ratio = (clamped - padLeft) / plotW;
    const idx = Math.round(ratio * (filteredTimeline.length - 1));
    setActiveIndex(Math.max(0, Math.min(filteredTimeline.length - 1, idx)));
  };

  // Allocation Donut Data
  const allocationSlices = useMemo(() => {
    if (holdings.length === 0 || totalMarketValueTwd <= 0) return [];
    if (allocMode === 'MARKET') {
      const tw = holdings
        .filter((h) => h.market === 'TW')
        .reduce((acc, h) => acc + h.marketValueTwd, 0);
      const us = holdings
        .filter((h) => h.market === 'US')
        .reduce((acc, h) => acc + h.marketValueTwd, 0);
      const list = [];
      if (tw > 0) {
        list.push({
          key: 'TW',
          label: '台股部位',
          sublabel: 'TWD 計價',
          valueTwd: tw,
          pct: (tw / totalMarketValueTwd) * 100,
          colorIndex: 0,
        });
      }
      if (us > 0) {
        list.push({
          key: 'US',
          label: '美股部位',
          sublabel: 'USD 計價',
          valueTwd: us,
          pct: (us / totalMarketValueTwd) * 100,
          colorIndex: 1,
        });
      }
      return list;
    }

    return holdings.map((h, idx) => ({
      key: `${h.market}:${h.symbol}`,
      symbol: h.symbol,
      label: h.symbol,
      sublabel: h.name,
      valueTwd: h.marketValueTwd,
      pct: h.allocationPct,
      colorIndex: idx % CHART_COLORS.length,
    }));
  }, [holdings, allocMode, totalMarketValueTwd]);

  const activeSlice = useMemo(() => {
    const target = hoveredSlice ?? selectedSymbol;
    if (!target) return null;
    return allocationSlices.find((s) => s.key === target || s.label === target) ?? null;
  }, [allocationSlices, hoveredSlice, selectedSymbol]);

  // Holding P&L ranking bars
  const sortedByPnl = useMemo(() => {
    return [...holdings].sort((a, b) => Math.abs(b.totalPnlTwd) - Math.abs(a.totalPnlTwd));
  }, [holdings]);

  const maxAbsPnl = useMemo(() => {
    return Math.max(1, ...sortedByPnl.map((h) => Math.abs(h.totalPnlTwd)));
  }, [sortedByPnl]);

  const activePointPnlStyle = getPnlStyle(activePoint?.totalPnlTwd ?? 0, colorConvention);

  return (
    <div className="space-y-6">
      {/* Primary Interactive Trend Chart */}
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-5">
          <div>
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>投資組合損益與淨值走勢</span>
              {activePoint && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{activePoint.date}</span>
                </>
              )}
            </div>

            {activePoint ? (
              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <span className="text-2xl sm:text-3xl font-bold tracking-tight font-mono-num text-slate-900 dark:text-white">
                  {chartMode === 'PNL'
                    ? formatCurrency(activePoint.totalPnlTwd, 'TWD', { signed: true })
                    : formatCurrency(activePoint.marketValueTwd, 'TWD')}
                </span>
                <span
                  className={`inline-flex items-center gap-1 text-sm font-semibold font-mono-num ${activePointPnlStyle.text}`}
                >
                  {activePoint.totalPnlTwd >= 0 ? (
                    <ArrowUpRight className="w-4 h-4" />
                  ) : (
                    <ArrowDownRight className="w-4 h-4" />
                  )}
                  {formatPercent(activePoint.returnPct)}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1">
                    (成本 {formatCurrency(activePoint.investedCapitalTwd, 'TWD')})
                  </span>
                </span>
              </div>
            ) : (
              <div className="text-lg font-semibold text-slate-400">尚無交易曲線資料</div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switch */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setChartMode('PNL')}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap shrink-0 ${
                  chartMode === 'PNL'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                總損益曲線
              </button>
              <button
                type="button"
                onClick={() => setChartMode('VALUE')}
                className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap shrink-0 ${
                  chartMode === 'VALUE'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                成本 vs 市值
              </button>
            </div>

            {/* Range Filter */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {(['1M', '3M', '6M', 'YTD', 'ALL'] as TimeRange[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setRange(r);
                    setActiveIndex(null);
                  }}
                  className={`min-h-[36px] px-2.5 py-1.5 rounded-lg text-xs font-medium font-mono-num transition whitespace-nowrap shrink-0 ${
                    range === r
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {r === 'ALL' ? '全部' : r}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* SVG Chart Area */}
        {chartGeometry && filteredTimeline.length > 0 ? (
          <div className="relative select-none">
            <svg
              viewBox={`0 0 ${svgWidth} ${svgHeight}`}
              className="w-full h-auto touch-pan-y cursor-crosshair overflow-visible"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                handlePointerScrub(e.clientX, rect);
              }}
              onMouseLeave={() => setActiveIndex(null)}
              onTouchStart={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (e.touches[0]) handlePointerScrub(e.touches[0].clientX, rect);
              }}
              onTouchMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (e.touches[0]) handlePointerScrub(e.touches[0].clientX, rect);
              }}
              onTouchEnd={() => setActiveIndex(null)}
            >
              <defs>
                <linearGradient id="pnlAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop
                    offset="0%"
                    stopColor={
                      chartMode === 'PNL'
                        ? activePointPnlStyle.stroke
                        : '#0284C7'
                    }
                    stopOpacity="0.22"
                  />
                  <stop
                    offset="100%"
                    stopColor={
                      chartMode === 'PNL'
                        ? activePointPnlStyle.stroke
                        : '#0284C7'
                    }
                    stopOpacity="0.0"
                  />
                </linearGradient>
              </defs>

              {/* Subtle Horizontal Gridlines */}
              {[0.2, 0.5, 0.8].map((ratio) => {
                const y = padTop + ratio * plotH;
                return (
                  <line
                    key={ratio}
                    x1={padLeft}
                    x2={svgWidth - padRight}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    className="text-slate-100 dark:text-slate-800"
                    strokeWidth="1"
                  />
                );
              })}

              {/* Zero baseline for PNL mode */}
              {chartMode === 'PNL' &&
                chartGeometry.zeroY >= padTop &&
                chartGeometry.zeroY <= padTop + plotH && (
                  <line
                    x1={padLeft}
                    x2={svgWidth - padRight}
                    y1={chartGeometry.zeroY}
                    y2={chartGeometry.zeroY}
                    stroke="currentColor"
                    className="text-slate-300 dark:text-slate-600"
                    strokeDasharray="4 4"
                    strokeWidth="1"
                  />
                )}

              {/* Area fill */}
              <path d={chartGeometry.areaPath} fill="url(#pnlAreaGrad)" />

              {/* Cost basis dashed curve in VALUE mode */}
              {chartMode === 'VALUE' && (
                <path
                  d={chartGeometry.costPath}
                  fill="none"
                  stroke="#94A3B8"
                  strokeWidth="2"
                  strokeDasharray="5 4"
                />
              )}

              {/* Primary Curve */}
              <path
                d={chartGeometry.linePath}
                fill="none"
                stroke={
                  chartMode === 'PNL'
                    ? activePointPnlStyle.stroke
                    : '#0284C7'
                }
                strokeWidth="2.5"
                strokeLinecap="round"
              />

              {/* X-axis date ticks */}
              {chartGeometry.primaryPoints.length > 0 &&
                [
                  0,
                  Math.floor((chartGeometry.primaryPoints.length - 1) / 2),
                  chartGeometry.primaryPoints.length - 1,
                ]
                  .filter((v, i, arr) => arr.indexOf(v) === i)
                  .map((idx) => {
                    const p = chartGeometry.primaryPoints[idx];
                    return (
                      <text
                        key={idx}
                        x={p.x}
                        y={svgHeight - 6}
                        textAnchor={
                          idx === 0
                            ? 'start'
                            : idx === chartGeometry.primaryPoints.length - 1
                              ? 'end'
                              : 'middle'
                        }
                        className="fill-slate-400 dark:fill-slate-500 text-[11px] font-mono-num"
                      >
                        {p.pt.label}
                      </text>
                    );
                  })}

              {/* Active Crosshair & Dot */}
              {(() => {
                const idx =
                  activeIndex !== null
                    ? activeIndex
                    : chartGeometry.primaryPoints.length - 1;
                const pt = chartGeometry.primaryPoints[idx];
                if (!pt) return null;
                return (
                  <g>
                    {activeIndex !== null && (
                      <line
                        x1={pt.x}
                        x2={pt.x}
                        y1={padTop}
                        y2={padTop + plotH}
                        stroke="currentColor"
                        className="text-slate-300 dark:text-slate-600"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                      />
                    )}
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r="5"
                      fill={
                        chartMode === 'PNL'
                          ? activePointPnlStyle.stroke
                          : '#0284C7'
                      }
                      stroke="white"
                      strokeWidth="2"
                    />
                  </g>
                );
              })()}
            </svg>

            {chartMode === 'VALUE' && (
              <div className="flex items-center gap-5 mt-2 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 h-0.5 bg-sky-600 rounded-full" />
                  投資組合市值
                </span>
                <span className="inline-flex items-center gap-2">
                  <span className="w-4 h-0.5 border-t-2 border-dashed border-slate-400" />
                  投入淨成本
                </span>
              </div>
            )}
          </div>
        ) : (
          <div className="h-44 flex items-center justify-center text-sm text-slate-400 dark:text-slate-500">
            新增買賣交易後，將自動繪製即時走勢圖表
          </div>
        )}
      </section>

      {/* Secondary Two-Column Visualizations: Allocation Donut + Holding P&L Bars */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Donut Allocation Chart */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-2">
              <PieChart className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                資產配置比例
              </h3>
            </div>
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setAllocMode('HOLDING')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap shrink-0 ${
                  allocMode === 'HOLDING'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                依標的
              </button>
              <button
                type="button"
                onClick={() => setAllocMode('MARKET')}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap shrink-0 ${
                  allocMode === 'MARKET'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                依市場
              </button>
            </div>
          </div>

          {allocationSlices.length > 0 ? (
            <div className="flex flex-col sm:flex-row items-center gap-6">
              {/* Donut SVG */}
              <div className="relative w-44 h-44 shrink-0">
                <svg viewBox="0 0 180 180" className="w-full h-full -rotate-90">
                  {(() => {
                    const radius = 68;
                    const circumference = 2 * Math.PI * radius;
                    let cumulativePct = 0;

                    return allocationSlices.map((slice) => {
                      const dashLen = (slice.pct / 100) * circumference;
                      const gap = allocationSlices.length > 1 ? 2.5 : 0;
                      const strokeDasharray = `${Math.max(0, dashLen - gap)} ${circumference}`;
                      const strokeDashoffset = -((cumulativePct / 100) * circumference);
                      cumulativePct += slice.pct;

                      const isActive =
                        activeSlice?.key === slice.key ||
                        (!activeSlice && false);
                      const isDimmed = activeSlice && activeSlice.key !== slice.key;

                      return (
                        <circle
                          key={slice.key}
                          cx="90"
                          cy="90"
                          r={radius}
                          fill="transparent"
                          stroke={CHART_COLORS[slice.colorIndex]}
                          className="dark:hidden transition-opacity duration-150 cursor-pointer"
                          strokeWidth={isActive ? 22 : 18}
                          strokeDasharray={strokeDasharray}
                          strokeDashoffset={strokeDashoffset}
                          opacity={isDimmed ? 0.35 : 1}
                          onMouseEnter={() => setHoveredSlice(slice.key)}
                          onMouseLeave={() => setHoveredSlice(null)}
                          onClick={() =>
                            onSelectSymbol(
                              selectedSymbol === slice.label ? null : slice.label
                            )
                          }
                        />
                      );
                    });
                  })()}
                  {(() => {
                    const radius = 68;
                    const circumference = 2 * Math.PI * radius;
                    let cumulativePct = 0;

                    return allocationSlices.map((slice) => {
                      const dashLen = (slice.pct / 100) * circumference;
                      const gap = allocationSlices.length > 1 ? 2.5 : 0;
                      const strokeDasharray = `${Math.max(0, dashLen - gap)} ${circumference}`;
                      const strokeDashoffset = -((cumulativePct / 100) * circumference);
                      cumulativePct += slice.pct;

                      const isActive = activeSlice?.key === slice.key;
                      const isDimmed = activeSlice && activeSlice.key !== slice.key;

                      return (
                        <circle
                          key={`dark-${slice.key}`}
                          cx="90"
                          cy="90"
                          r={radius}
                          fill="transparent"
                          stroke={CHART_COLORS_DARK[slice.colorIndex]}
                          className="hidden dark:block transition-opacity duration-150 cursor-pointer"
                          strokeWidth={isActive ? 22 : 18}
                          strokeDasharray={strokeDasharray}
                          strokeDashoffset={strokeDashoffset}
                          opacity={isDimmed ? 0.35 : 1}
                          onMouseEnter={() => setHoveredSlice(slice.key)}
                          onMouseLeave={() => setHoveredSlice(null)}
                          onClick={() =>
                            onSelectSymbol(
                              selectedSymbol === slice.label ? null : slice.label
                            )
                          }
                        />
                      );
                    });
                  })()}
                </svg>

                {/* Center Readout */}
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-4">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate max-w-full">
                    {activeSlice ? activeSlice.label : '目前總市值'}
                  </span>
                  <span className="text-base font-bold font-mono-num text-slate-900 dark:text-white mt-0.5">
                    {activeSlice
                      ? `${activeSlice.pct.toFixed(1)}%`
                      : formatCurrency(totalMarketValueTwd, 'TWD', { compact: true })}
                  </span>
                  {activeSlice && (
                    <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                      {formatCurrency(activeSlice.valueTwd, 'TWD', { compact: true })}
                    </span>
                  )}
                </div>
              </div>

              {/* Legend List */}
              <div className="flex-1 w-full divide-y divide-slate-100 dark:divide-slate-800">
                {allocationSlices.map((slice) => {
                  const isActive = activeSlice?.key === slice.key;
                  return (
                    <button
                      key={slice.key}
                      type="button"
                      onMouseEnter={() => setHoveredSlice(slice.key)}
                      onMouseLeave={() => setHoveredSlice(null)}
                      onClick={() =>
                        onSelectSymbol(
                          selectedSymbol === slice.label ? null : slice.label
                        )
                      }
                      className={`w-full min-h-[44px] py-2 px-2 -mx-2 rounded-xl flex items-center justify-between gap-3 text-left transition ${
                        isActive
                          ? 'bg-slate-50 dark:bg-slate-800/80'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0 dark:hidden"
                          style={{ backgroundColor: CHART_COLORS[slice.colorIndex] }}
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0 hidden dark:inline-block"
                          style={{ backgroundColor: CHART_COLORS_DARK[slice.colorIndex] }}
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                            {slice.label}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                            {slice.sublabel}
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-sm font-semibold font-mono-num text-slate-900 dark:text-white">
                          {slice.pct.toFixed(1)}%
                        </div>
                        <div className="text-xs font-mono-num text-slate-500 dark:text-slate-400">
                          {formatCurrency(slice.valueTwd, 'TWD', { compact: true })}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="h-44 flex items-center justify-center text-sm text-slate-400 dark:text-slate-500">
              目前無持股部位
            </div>
          )}
        </section>

        {/* Holding P&L Contribution Bar Chart */}
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3 mb-5">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                個股損益貢獻分析
              </h3>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              含未實現 + 已實現 + 股息
            </span>
          </div>

          {sortedByPnl.length > 0 ? (
            <div className="space-y-4">
              {sortedByPnl.map((h) => {
                const pnlStyle = getPnlStyle(h.totalPnlTwd, colorConvention);
                const widthPct = Math.max(
                  6,
                  Math.min(100, (Math.abs(h.totalPnlTwd) / maxAbsPnl) * 100)
                );

                return (
                  <div key={`${h.market}:${h.symbol}`} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                      <div className="flex items-baseline gap-2 min-w-0">
                        <span className="font-semibold text-slate-900 dark:text-white font-mono-num">
                          {h.symbol}
                        </span>
                        <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {h.name}
                        </span>
                      </div>
                      <div className="flex items-baseline gap-2 shrink-0 font-mono-num">
                        <span className={`font-semibold ${pnlStyle.text}`}>
                          {formatCurrency(h.totalPnlTwd, 'TWD', { signed: true })}
                        </span>
                        <span className={`text-xs ${pnlStyle.text}`}>
                          ({formatPercent(h.totalReturnPct)})
                        </span>
                      </div>
                    </div>

                    <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${pnlStyle.bar}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="h-44 flex items-center justify-center text-sm text-slate-400 dark:text-slate-500">
              新增交易後即可檢視各標的損益貢獻
            </div>
          )}
        </section>
      </div>

      {/* Technical Indicator: KD(9,3,3) Analysis Chart */}
      <KDAnalysisChart
        holdings={holdings}
        selectedSymbol={selectedSymbol}
        colorConvention={colorConvention}
      />
    </div>
  );
};
