import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  Layers,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  HoldingPosition,
  Market,
  TradeRecord,
} from '../types/stock';
import {
  buildCostBasisAnalysis,
  estimateTwFeeAndTax,
  formatCurrency,
  getSecurityTypeLabel,
} from '../utils/portfolioEngine';
import { getPnlStyle } from '../utils/themeColors';

interface CostAnalysisModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTarget: { symbol: string; market: Market } | null;
  holdings: HoldingPosition[];
  closedPositions: HoldingPosition[];
  trades: TradeRecord[];
  marketPrices: Record<string, number>;
  settings: AppSettings;
}

export const CostAnalysisModal: React.FC<CostAnalysisModalProps> = ({
  isOpen,
  onClose,
  initialTarget,
  holdings,
  closedPositions,
  trades,
  marketPrices,
  settings,
}) => {
  const allPositions = useMemo(
    () => [...holdings, ...closedPositions],
    [holdings, closedPositions]
  );

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [simLotsOrShares, setSimLotsOrShares] = useState('');
  const [simUnitMode, setSimUnitMode] = useState<'LOTS' | 'SHARES'>('LOTS');
  const [simPrice, setSimPrice] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSelectedKey(
      initialTarget ? `${initialTarget.market}:${initialTarget.symbol}` : null
    );
    setSimLotsOrShares('');
    setSimPrice('');
  }, [isOpen, initialTarget]);

  const activeTarget = useMemo(() => {
    if (selectedKey) {
      const found = allPositions.find(
        (p) => `${p.market}:${p.symbol}` === selectedKey
      );
      if (found) return found;
    }
    if (initialTarget) {
      const found = allPositions.find(
        (p) =>
          p.market === initialTarget.market && p.symbol === initialTarget.symbol
      );
      if (found) return found;
    }
    return allPositions[0] ?? null;
  }, [selectedKey, initialTarget, allPositions]);

  const analysis = useMemo(() => {
    if (!activeTarget) return null;
    const key = `${activeTarget.market}:${activeTarget.symbol}`;
    const currentPrice = marketPrices[key] ?? activeTarget.currentPrice;
    return buildCostBasisAnalysis(
      trades,
      activeTarget.symbol,
      activeTarget.market,
      currentPrice,
      settings
    );
  }, [activeTarget, trades, marketPrices, settings]);

  // What-if simulator calculation
  const simResult = useMemo(() => {
    if (!analysis) return null;
    const rawQty = parseFloat(simLotsOrShares) || 0;
    const addShares =
      analysis.market === 'TW' && simUnitMode === 'LOTS' ? rawQty * 1000 : rawQty;
    const addPrice = parseFloat(simPrice) || 0;
    if (addShares <= 0 || addPrice <= 0) return null;

    const feeEst = estimateTwFeeAndTax(
      'BUY',
      analysis.market,
      analysis.symbol,
      addShares,
      addPrice,
      settings,
      analysis.securityType,
      analysis.name
    );
    const addTotalCost = addShares * addPrice + feeEst.fee + feeEst.tax;
    const newShares = analysis.currentShares + addShares;
    const newTotalCost = analysis.currentCostBasis + addTotalCost;
    const newAvgCost = newShares > 0 ? newTotalCost / newShares : 0;
    const avgCostDiff = newAvgCost - analysis.currentAvgCost;

    return {
      addShares,
      addFee: feeEst.fee,
      addTotalCost,
      newShares,
      newTotalCost,
      newAvgCost,
      avgCostDiff,
    };
  }, [analysis, simLotsOrShares, simUnitMode, simPrice, settings]);

  if (!isOpen || !analysis) return null;

  const currency = analysis.market === 'US' ? 'USD' : 'TWD';
  const unitDecimals = analysis.market === 'US' ? 2 : 2;
  const totalFeeDenom = analysis.totalBuyGross + analysis.totalBuyFees;
  const feeSharePct =
    totalFeeDenom > 0 ? (analysis.totalBuyFees / totalFeeDenom) * 100 : 0;
  const grossSharePct = totalFeeDenom > 0 ? 100 - feeSharePct : 100;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-xs p-0 md:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="cost-analysis-title"
        className="w-full md:max-w-2xl max-h-[92dvh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-slate-900 border-t md:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Mobile Drag Handle */}
        <div className="pt-3 pb-1 md:hidden shrink-0">
          <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-slate-500 dark:text-slate-400" />
              <h2
                id="cost-analysis-title"
                className="text-lg font-semibold text-slate-900 dark:text-white"
              >
                成本均價分析
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
              {analysis.symbol} {analysis.name} ·{' '}
              {analysis.market === 'TW'
                ? getSecurityTypeLabel(analysis.securityType)
                : '美股 USD'}{' '}
              · 移動加權平均成本法
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉成本分析"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto px-6 py-5 space-y-6 pb-safe">
          {/* Position Switcher (if > 1 stock) */}
          {allPositions.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {allPositions.map((p) => {
                const k = `${p.market}:${p.symbol}`;
                const isSelected =
                  `${analysis.market}:${analysis.symbol}` === k;
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setSelectedKey(k);
                      setSimLotsOrShares('');
                      setSimPrice('');
                    }}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium transition whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-semibold'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <span className="font-mono-num">{p.symbol}</span> {p.name}
                  </button>
                );
              })}
            </div>
          )}

          {/* Core Cost Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 p-3.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                帳面平均成本
              </div>
              <div className="text-lg font-bold font-mono-num text-slate-900 dark:text-white">
                {formatCurrency(analysis.currentAvgCost, currency, {
                  decimals: unitDecimals,
                })}
              </div>
              <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 font-mono-num">
                目前現價{' '}
                {formatCurrency(analysis.currentPrice, currency, {
                  decimals: unitDecimals,
                })}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 p-3.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                損益兩平賣價
              </div>
              <div className="text-lg font-bold font-mono-num text-slate-900 dark:text-white">
                {formatCurrency(analysis.breakevenSellPrice, currency, {
                  decimals: unitDecimals,
                })}
              </div>
              <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 font-mono-num">
                含賣出費 {analysis.sellFeeRatePct.toFixed(3)}% + 稅{' '}
                {analysis.sellTaxRatePct.toFixed(1)}%
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 p-3.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                含息降本均價
              </div>
              <div className="text-lg font-bold font-mono-num text-slate-900 dark:text-white">
                {formatCurrency(analysis.dividendAdjustedAvgCost, currency, {
                  decimals: unitDecimals,
                })}
              </div>
              <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 font-mono-num">
                已領股息{' '}
                {formatCurrency(analysis.totalDividends, currency, {
                  decimals: currency === 'USD' ? 2 : 0,
                })}
              </div>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 p-3.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                剩餘持倉總成本
              </div>
              <div className="text-lg font-bold font-mono-num text-slate-900 dark:text-white">
                {formatCurrency(analysis.currentCostBasis, currency, {
                  decimals: currency === 'USD' ? 2 : 0,
                })}
              </div>
              <div className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 font-mono-num">
                {analysis.currentShares.toLocaleString('en-US')} 股
                {analysis.market === 'TW' && analysis.currentShares >= 1000
                  ? ` (${Number((analysis.currentShares / 1000).toFixed(3))} 張)`
                  : ''}
              </div>
            </div>
          </div>

          {/* Cost Composition Bar (Principal vs Transaction Fees) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                累計買入成本結構拆解
              </span>
              <span className="font-mono-num text-slate-500 dark:text-slate-400">
                成交價金{' '}
                {formatCurrency(analysis.totalBuyGross, currency, {
                  decimals: currency === 'USD' ? 2 : 0,
                })}{' '}
                · 買入手續費{' '}
                {formatCurrency(analysis.totalBuyFees, currency, {
                  decimals: currency === 'USD' ? 2 : 0,
                })}{' '}
                ({feeSharePct.toFixed(2)}%)
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
              <div
                className="h-full bg-slate-900 dark:bg-slate-100"
                style={{ width: `${grossSharePct}%` }}
                title={`純買入成交價金 ${grossSharePct.toFixed(2)}%`}
              />
              {feeSharePct > 0 && (
                <div
                  className="h-full bg-amber-500"
                  style={{ width: `${Math.max(1.5, feeSharePct)}%` }}
                  title={`買入手續費 ${feeSharePct.toFixed(2)}%`}
                />
              )}
            </div>
          </div>

          {/* Step-by-Step Historical Weighted Average Calculation Trail */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                歷史加權平均成本計算歷程（共 {analysis.steps.length} 筆）
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                依時間順序逐步推算
              </span>
            </div>

            <div className="border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
              {analysis.steps.map((step, idx) => {
                const avgDelta = step.avgCostAfter - step.avgCostBefore;
                const showAvgDelta = idx > 0 && step.type === 'BUY' && Math.abs(avgDelta) > 0.0001;
                const deltaStyle = getPnlStyle(
                  step.type === 'SELL' ? step.realizedPnl ?? 0 : -avgDelta,
                  settings.colorConvention
                );

                const typeText =
                  step.type === 'BUY'
                    ? '買入加倉'
                    : step.type === 'SELL'
                      ? '賣出減倉'
                      : '現金股息';

                return (
                  <div key={step.tradeId} className="p-4 space-y-2 bg-white dark:bg-slate-900">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex items-baseline gap-2 text-sm">
                        <span className="font-mono-num text-xs text-slate-400 dark:text-slate-500">
                          #{idx + 1}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {typeText}
                        </span>
                        <span className="font-mono-num text-xs text-slate-500 dark:text-slate-400">
                          {step.date}
                        </span>
                        {step.note && (
                          <span className="text-xs text-slate-400 dark:text-slate-500">
                            · {step.note}
                          </span>
                        )}
                      </div>

                      <div className="flex items-baseline gap-2 font-mono-num">
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          異動後均價
                        </span>
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {step.sharesAfter > 0
                            ? formatCurrency(step.avgCostAfter, currency, {
                                decimals: unitDecimals,
                              })
                            : '已出清'}
                        </span>
                        {showAvgDelta && (
                          <span
                            className={`inline-flex items-center text-xs font-medium ${deltaStyle.text}`}
                          >
                            {avgDelta > 0 ? (
                              <ArrowUpRight className="w-3 h-3" />
                            ) : (
                              <ArrowDownRight className="w-3 h-3" />
                            )}
                            {avgDelta > 0 ? '+' : ''}
                            {avgDelta.toFixed(2)}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Explicit Formula Breakdown */}
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-xs text-slate-600 dark:text-slate-300 font-mono-num leading-relaxed">
                      {step.type === 'BUY' && (
                        <div>
                          ({formatCurrency(step.costBasisBefore, currency, {
                            decimals: currency === 'USD' ? 2 : 0,
                          })}{' '}
                          + 成交{' '}
                          {formatCurrency(step.grossAmount, currency, {
                            decimals: currency === 'USD' ? 2 : 0,
                          })}
                          {step.fee + step.tax > 0
                            ? ` + 費稅 ${formatCurrency(step.fee + step.tax, currency, {
                                decimals: currency === 'USD' ? 2 : 0,
                              })}`
                            : ''}
                          ) ÷ ({step.sharesBefore.toLocaleString('en-US')} +{' '}
                          {step.shares.toLocaleString('en-US')} 股) ={' '}
                          <strong className="text-slate-900 dark:text-white">
                            {formatCurrency(step.avgCostAfter, currency, {
                              decimals: unitDecimals,
                            })}
                          </strong>
                        </div>
                      )}

                      {step.type === 'SELL' && (
                        <div className="space-y-0.5">
                          <div>
                            賣出 {step.shares.toLocaleString('en-US')} 股 ×{' '}
                            {formatCurrency(step.price, currency, {
                              decimals: unitDecimals,
                            })}{' '}
                            · 依賣出前均價{' '}
                            {formatCurrency(step.avgCostBefore, currency, {
                              decimals: unitDecimals,
                            })}{' '}
                            結轉成本{' '}
                            {formatCurrency(Math.abs(step.costDelta), currency, {
                              decimals: currency === 'USD' ? 2 : 0,
                            })}
                          </div>
                          {step.realizedPnl !== undefined && (
                            <div className={deltaStyle.text}>
                              本次結算已實現損益：
                              {formatCurrency(step.realizedPnl, currency, {
                                signed: true,
                                decimals: currency === 'USD' ? 2 : 0,
                              })}
                              （剩餘股數 {step.sharesAfter.toLocaleString('en-US')} 股，帳面均價維持不變）
                            </div>
                          )}
                        </div>
                      )}

                      {step.type === 'DIVIDEND' && (
                        <div>
                          配息 {step.shares.toLocaleString('en-US')} 股 ×{' '}
                          {formatCurrency(step.price, currency, {
                            decimals: unitDecimals,
                          })}{' '}
                          = 實領{' '}
                          <strong className="text-slate-900 dark:text-white">
                            {formatCurrency(step.dividendNet ?? 0, currency, {
                              decimals: currency === 'USD' ? 2 : 0,
                            })}
                          </strong>
                          （帳面均價不變，可用於降低含息持有成本）
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Interactive What-If Average Cost Simulator */}
          {analysis.currentShares > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    加碼 / 攤平均價試算
                  </h3>
                </div>
                {analysis.market === 'TW' && (
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() => setSimUnitMode('LOTS')}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                        simUnitMode === 'LOTS'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      以張輸入
                    </button>
                    <button
                      type="button"
                      onClick={() => setSimUnitMode('SHARES')}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition ${
                        simUnitMode === 'SHARES'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      以股輸入
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="sim-qty"
                    className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                  >
                    預計加碼數量 (
                    {analysis.market === 'TW' && simUnitMode === 'LOTS' ? '張' : '股'})
                  </label>
                  <input
                    id="sim-qty"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={simLotsOrShares}
                    onChange={(e) => setSimLotsOrShares(e.target.value)}
                    placeholder={
                      analysis.market === 'TW' && simUnitMode === 'LOTS' ? '2' : '2000'
                    }
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm font-mono-num text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="sim-price"
                      className="text-[11px] text-slate-500 dark:text-slate-400"
                    >
                      預計買入價格 ({currency})
                    </label>
                    <button
                      type="button"
                      onClick={() => setSimPrice(String(analysis.currentPrice))}
                      className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline font-mono-num"
                    >
                      帶入現價 {analysis.currentPrice}
                    </button>
                  </div>
                  <input
                    id="sim-price"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={simPrice}
                    onChange={(e) => setSimPrice(e.target.value)}
                    placeholder={String(analysis.currentPrice)}
                    className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-base sm:text-sm font-mono-num text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
                  />
                </div>
              </div>

              {simResult && (
                <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num">
                  <div className="text-slate-600 dark:text-slate-300">
                    加碼後總股數{' '}
                    <strong className="text-slate-900 dark:text-white">
                      {simResult.newShares.toLocaleString('en-US')} 股
                    </strong>
                    {analysis.market === 'TW' && simResult.newShares >= 1000
                      ? ` (${Number((simResult.newShares / 1000).toFixed(3))} 張)`
                      : ''}{' '}
                    · 預估手續費{' '}
                    {formatCurrency(simResult.addFee, currency, {
                      decimals: currency === 'USD' ? 2 : 0,
                    })}
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    試算新均價{' '}
                    {formatCurrency(simResult.newAvgCost, currency, {
                      decimals: unitDecimals,
                    })}{' '}
                    <span
                      className={`text-xs font-semibold ${
                        simResult.avgCostDiff <= 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      ({simResult.avgCostDiff >= 0 ? '+' : ''}
                      {simResult.avgCostDiff.toFixed(2)})
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
