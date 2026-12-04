import React, { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Edit3,
  Layers,
  Plus,
  RefreshCw,
  TrendingDown,
} from 'lucide-react';
import type {
  ColorConvention,
  HoldingPosition,
  Market,
  QuoteMeta,
  TradeType,
} from '../types/stock';
import {
  formatCurrency,
  formatPercent,
  getSecurityTypeLabel,
} from '../utils/portfolioEngine';
import { getPnlStyle } from '../utils/themeColors';

interface HoldingsListProps {
  holdings: HoldingPosition[];
  closedPositions: HoldingPosition[];
  quoteMeta: Record<string, QuoteMeta>;
  isSyncingQuotes: boolean;
  lastSyncedAt: string | null;
  colorConvention: ColorConvention;
  selectedSymbol: string | null;
  onSyncQuotes: () => void;
  onUpdatePrice: (key: string, newPrice: number) => void;
  onOpenCostAnalysis: (target: { symbol: string; market: Market }) => void;
  onQuickTrade: (prefill: {
    symbol: string;
    name: string;
    market: Market;
    type: TradeType;
  }) => void;
}

export const HoldingsList: React.FC<HoldingsListProps> = ({
  holdings,
  closedPositions,
  quoteMeta,
  isSyncingQuotes,
  lastSyncedAt,
  colorConvention,
  selectedSymbol,
  onSyncQuotes,
  onUpdatePrice,
  onOpenCostAnalysis,
  onQuickTrade,
}) => {
  const [editingPriceKey, setEditingPriceKey] = useState<string | null>(null);
  const [draftPrice, setDraftPrice] = useState('');
  const [showClosed, setShowClosed] = useState(false);

  const startEditPrice = (h: HoldingPosition) => {
    setEditingPriceKey(`${h.market}:${h.symbol}`);
    setDraftPrice(String(h.currentPrice));
  };

  const commitPrice = (key: string) => {
    const val = parseFloat(draftPrice);
    if (!isNaN(val) && val > 0) {
      onUpdatePrice(key, val);
    }
    setEditingPriceKey(null);
  };

  if (holdings.length === 0 && closedPositions.length === 0) {
    return (
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center">
        <p className="text-base font-medium text-slate-900 dark:text-white mb-1">
          目前尚未建立任何持股部位
        </p>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          點擊「記一筆」輸入買入資訊後，系統將自動追蹤平均成本與即時未實現損益。
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              目前持有部位
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {lastSyncedAt
                ? `已同步最新市場報價 (${lastSyncedAt}) · 點擊現價可自訂試算`
                : '點擊「現價」可直接修改市價，或點擊右側同步當下最新股價'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {holdings.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onOpenCostAnalysis({
                    symbol: holdings[0].symbol,
                    market: holdings[0].market,
                  })
                }
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                成本均價分析
              </button>
            )}
            <button
              type="button"
              onClick={onSyncQuotes}
              disabled={isSyncingQuotes || holdings.length === 0}
              className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 transition whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isSyncingQuotes ? 'animate-spin' : ''}`}
              />
              {isSyncingQuotes ? '抓取報價中...' : '同步最新股價'}
            </button>
            {closedPositions.length > 0 && (
              <button
                type="button"
                onClick={() => setShowClosed((prev) => !prev)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition whitespace-nowrap"
              >
                {showClosed
                  ? '隱藏已出清'
                  : `已出清 (${closedPositions.length})`}
              </button>
            )}
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {holdings.map((h) => {
            const key = `${h.market}:${h.symbol}`;
            const currency = h.market === 'US' ? 'USD' : 'TWD';
            const decimals = h.market === 'US' ? 2 : 2;
            const pnlStyle = getPnlStyle(h.unrealizedPnl, colorConvention);
            const isHighlighted = selectedSymbol === h.symbol;
            const isEditing = editingPriceKey === key;
            const meta = quoteMeta[key];
            const dailyChangeStyle = getPnlStyle(meta?.change ?? 0, colorConvention);

            return (
              <div
                key={key}
                className={`p-5 sm:px-6 transition-colors ${
                  isHighlighted
                    ? 'bg-slate-50 dark:bg-slate-800/70'
                    : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  {/* Identity & Clean Unboxed Metadata */}
                  <div className="flex items-start justify-between lg:justify-start gap-4 min-w-0">
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2.5">
                        <span className="text-base font-bold font-mono-num text-slate-900 dark:text-white">
                          {h.symbol}
                        </span>
                        <span className="text-sm font-medium text-slate-700 dark:text-slate-300 truncate">
                          {h.name}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono-num">
                        <span>
                          {h.market === 'TW'
                            ? getSecurityTypeLabel(h.securityType)
                            : '美股 USD'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {h.shares.toLocaleString('en-US')} 股
                          {h.market === 'TW' && h.shares >= 1000
                            ? ` (${Number((h.shares / 1000).toFixed(3))} 張)`
                            : ''}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>佔比 {h.allocationPct.toFixed(1)}%</span>
                        {meta?.source && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-sans">
                              {meta.manual ? '手動試算' : meta.source}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Mobile Quick Return Highlight */}
                    <div className="text-right lg:hidden shrink-0">
                      <div className={`text-base font-bold font-mono-num ${pnlStyle.text}`}>
                        {formatCurrency(h.unrealizedPnl, currency, {
                          signed: true,
                          decimals: h.market === 'US' ? 2 : 0,
                        })}
                      </div>
                      <div
                        className={`inline-flex items-center justify-end gap-0.5 text-xs font-semibold font-mono-num ${pnlStyle.text}`}
                      >
                        {h.unrealizedPnl >= 0 ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        )}
                        {formatPercent(h.unrealizedReturnPct)}
                      </div>
                    </div>
                  </div>

                  {/* Numeric Metrics Grid */}
                  <div className="grid grid-cols-3 sm:grid-cols-4 lg:flex lg:items-center gap-4 lg:gap-7">
                    {/* Avg Cost (Clickable to open Cost Analysis) */}
                    <div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 mb-0.5">
                        平均成本
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCostAnalysis({
                            symbol: h.symbol,
                            market: h.market,
                          })
                        }
                        className="text-sm font-medium font-mono-num text-slate-800 dark:text-slate-200 hover:text-sky-600 dark:hover:text-sky-400 underline decoration-dotted underline-offset-4 transition text-left"
                        title="點擊查看成本均價分析"
                      >
                        {formatCurrency(h.avgCost, currency, { decimals })}
                      </button>
                    </div>

                    {/* Current Price (Inline Editable + Daily Change) */}
                    <div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 mb-0.5">
                        即時現價
                      </div>
                      {isEditing ? (
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            commitPrice(key);
                          }}
                          className="flex items-center gap-1"
                        >
                          <input
                            type="number"
                            inputMode="decimal"
                            step="any"
                            autoFocus
                            value={draftPrice}
                            onChange={(e) => setDraftPrice(e.target.value)}
                            onBlur={() => commitPrice(key)}
                            className="w-24 min-h-[36px] px-2 rounded-lg border border-slate-900 dark:border-white bg-white dark:bg-slate-800 text-base sm:text-sm font-mono-num text-slate-900 dark:text-white focus:outline-none"
                          />
                          <button
                            type="submit"
                            aria-label="確認市價"
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </form>
                      ) : (
                        <div>
                          <button
                            type="button"
                            onClick={() => startEditPrice(h)}
                            className="inline-flex items-center gap-1.5 text-sm font-semibold font-mono-num text-slate-900 dark:text-white hover:text-sky-600 dark:hover:text-sky-400 transition group"
                            title="點擊更新試算現價"
                          >
                            <span>
                              {formatCurrency(h.currentPrice, currency, { decimals })}
                            </span>
                            <Edit3 className="w-3 h-3 text-slate-400 group-hover:text-sky-600 dark:group-hover:text-sky-400" />
                          </button>
                          {meta && meta.change !== undefined && !meta.manual && (
                            <div
                              className={`text-[11px] font-mono-num ${dailyChangeStyle.text}`}
                            >
                              {meta.change >= 0 ? '▲' : '▼'}{' '}
                              {Math.abs(meta.change).toFixed(2)}
                              {meta.changePct !== undefined &&
                                ` (${formatPercent(meta.changePct)})`}
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Market Value */}
                    <div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 mb-0.5">
                        目前市值
                      </div>
                      <div className="text-sm font-semibold font-mono-num text-slate-900 dark:text-white">
                        {formatCurrency(h.marketValue, currency, {
                          decimals: h.market === 'US' ? 2 : 0,
                        })}
                      </div>
                    </div>

                    {/* Desktop Unrealized P&L */}
                    <div className="hidden lg:block text-right min-w-[132px]">
                      <div className="text-[11px] text-slate-400 dark:text-slate-500 mb-0.5">
                        未實現損益
                      </div>
                      <div className={`text-sm font-bold font-mono-num ${pnlStyle.text}`}>
                        {formatCurrency(h.unrealizedPnl, currency, {
                          signed: true,
                          decimals: h.market === 'US' ? 2 : 0,
                        })}{' '}
                        <span className="text-xs font-semibold">
                          ({formatPercent(h.unrealizedReturnPct)})
                        </span>
                      </div>
                    </div>

                    {/* Quick Actions */}
                    <div className="col-span-3 sm:col-span-1 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenCostAnalysis({
                            symbol: h.symbol,
                            market: h.market,
                          })
                        }
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-1 transition whitespace-nowrap"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        均價分析
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onQuickTrade({
                            symbol: h.symbol,
                            name: h.name,
                            market: h.market,
                            type: 'BUY',
                          })
                        }
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-1 transition whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        加碼
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onQuickTrade({
                            symbol: h.symbol,
                            name: h.name,
                            market: h.market,
                            type: 'SELL',
                          })
                        }
                        className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 inline-flex items-center gap-1 transition whitespace-nowrap"
                      >
                        <TrendingDown className="w-3.5 h-3.5" />
                        賣出
                      </button>
                    </div>
                  </div>
                </div>

                {(Math.abs(h.realizedPnl) > 0.01 || h.dividendIncome > 0.01) && (
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    {Math.abs(h.realizedPnl) > 0.01 && (
                      <span>
                        已實現損益：
                        <strong className={getPnlStyle(h.realizedPnl, colorConvention).text}>
                          {formatCurrency(h.realizedPnl, currency, {
                            signed: true,
                            decimals: h.market === 'US' ? 2 : 0,
                          })}
                        </strong>
                      </span>
                    )}
                    {h.dividendIncome > 0.01 && (
                      <span>
                        累計現金股息：
                        <strong className="text-slate-800 dark:text-slate-200">
                          {formatCurrency(h.dividendIncome, currency, {
                            decimals: h.market === 'US' ? 2 : 0,
                          })}
                        </strong>
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {showClosed && closedPositions.length > 0 && (
        <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              已出清標的損益結算
            </h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {closedPositions.map((c) => {
              const currency = c.market === 'US' ? 'USD' : 'TWD';
              const pnlStyle = getPnlStyle(c.totalPnl, colorConvention);
              return (
                <div
                  key={`${c.market}:${c.symbol}`}
                  className="px-5 sm:px-6 py-4 flex items-center justify-between gap-4"
                >
                  <div>
                    <div className="flex items-baseline gap-2">
                      <span className="font-bold font-mono-num text-slate-900 dark:text-white">
                        {c.symbol}
                      </span>
                      <span className="text-sm text-slate-600 dark:text-slate-400">
                        {c.name}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 dark:text-slate-500 mt-0.5 font-mono-num">
                      最後交易 {c.lastTradeDate} · 累計投入{' '}
                      {formatCurrency(c.totalInvestedHistorical, currency, {
                        decimals: c.market === 'US' ? 2 : 0,
                      })}
                    </div>
                  </div>
                  <div className="flex items-center gap-4 shrink-0">
                    <div className="text-right font-mono-num">
                      <div className={`text-sm font-bold ${pnlStyle.text}`}>
                        {formatCurrency(c.totalPnl, currency, {
                          signed: true,
                          decimals: c.market === 'US' ? 2 : 0,
                        })}
                      </div>
                      <div className={`text-xs ${pnlStyle.text}`}>
                        {formatPercent(c.totalReturnPct)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenCostAnalysis({
                          symbol: c.symbol,
                          market: c.market,
                        })
                      }
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap"
                    >
                      歷程
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
