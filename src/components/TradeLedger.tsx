import React, { useMemo, useRef, useState } from 'react';
import { Download, Edit2, Search, Trash2, Upload } from 'lucide-react';
import type { ColorConvention, EnrichedTradeRecord, TradeRecord, TradeType } from '../types/stock';
import {
  exportTradesToCSV,
  formatCurrency,
  formatPercent,
  parseCSVToTrades,
} from '../utils/portfolioEngine';
import { getPnlStyle } from '../utils/themeColors';

interface TradeLedgerProps {
  trades: EnrichedTradeRecord[];
  rawTrades: TradeRecord[];
  colorConvention: ColorConvention;
  onEdit: (trade: TradeRecord) => void;
  onDelete: (id: string) => void;
  onImportTrades: (imported: TradeRecord[]) => void;
}

export const TradeLedger: React.FC<TradeLedgerProps> = ({
  trades,
  rawTrades,
  colorConvention,
  onEdit,
  onDelete,
  onImportTrades,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | TradeType>('ALL');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trades.filter((t) => {
      if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
      if (!q) return true;
      return (
        t.symbol.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        (t.note && t.note.toLowerCase().includes(q))
      );
    });
  }, [trades, typeFilter, search]);

  const handleExportCSV = () => {
    const csv = exportTradesToCSV(rawTrades);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stock-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        const imported = parseCSVToTrades(reader.result);
        if (imported.length > 0) {
          onImportTrades(imported);
        }
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const typeLabel = (type: TradeType) => {
    if (type === 'BUY') return '買入';
    if (type === 'SELL') return '賣出';
    return '股息';
  };

  return (
    <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
      {/* Toolbar */}
      <div className="p-5 sm:px-6 border-b border-slate-100 dark:border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              買賣交易與股息紀錄
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              共 {filtered.length} 筆明細（依交易日期由新到舊排序）
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={handleFileChange}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              匯入 CSV
            </button>
            <button
              type="button"
              onClick={handleExportCSV}
              disabled={rawTrades.length === 0}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 inline-flex items-center gap-1.5 transition whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              匯出 CSV
            </button>
          </div>
        </div>

        {/* Search + Filter Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜尋代號、名稱或備註..."
              className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/70 text-base sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
            />
          </div>

          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 self-start">
            {(
              [
                { id: 'ALL', label: '全部' },
                { id: 'BUY', label: '買入' },
                { id: 'SELL', label: '賣出' },
                { id: 'DIVIDEND', label: '股息' },
              ] as { id: 'ALL' | TradeType; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                  typeFilter === tab.id
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Trade Rows */}
      {filtered.length > 0 ? (
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {filtered.map((t) => {
            const currency = t.market === 'US' ? 'USD' : 'TWD';
            const decimals = t.market === 'US' ? 2 : 0;
            const hasRealized = t.type === 'SELL' && t.realizedPnl !== undefined;
            const realizedStyle = getPnlStyle(t.realizedPnl ?? 0, colorConvention);
            const isConfirming = confirmDeleteId === t.id;

            return (
              <div
                key={t.id}
                className="p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {typeLabel(t.type)}
                    </span>
                    <span className="text-sm font-bold font-mono-num text-slate-900 dark:text-white">
                      {t.symbol}
                    </span>
                    <span className="text-sm text-slate-600 dark:text-slate-300">
                      {t.name}
                    </span>
                  </div>

                  {/* Clean unboxed metadata with middle dot separators */}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    <span>{t.date}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t.shares.toLocaleString('en-US')} 股 ×{' '}
                      {formatCurrency(t.price, currency, {
                        decimals: t.market === 'US' ? 2 : 1,
                      })}
                    </span>
                    {(t.fee > 0 || t.tax > 0) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>
                          費稅 {formatCurrency(t.fee + t.tax, currency, { decimals })}
                        </span>
                      </>
                    )}
                    {t.note && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans text-slate-500 dark:text-slate-400">
                          {t.note}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                  <div className="sm:text-right font-mono-num">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">
                      {t.type === 'BUY' ? '投入 ' : '實收 '}
                      {formatCurrency(Math.abs(t.netCashFlow), currency, { decimals })}
                    </div>
                    {hasRealized && (
                      <div className={`text-xs font-semibold ${realizedStyle.text}`}>
                        已實現{' '}
                        {formatCurrency(t.realizedPnl!, currency, {
                          signed: true,
                          decimals,
                        })}{' '}
                        ({formatPercent(t.realizedReturnPct ?? 0)})
                      </div>
                    )}
                  </div>

                  {/* Action Buttons */}
                  <div className="flex items-center gap-1">
                    {isConfirming ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDelete(t.id);
                            setConfirmDeleteId(null);
                          }}
                          className="min-h-[38px] px-3 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition"
                        >
                          確認刪除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300"
                        >
                          取消
                        </button>
                      </div>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => onEdit(t)}
                          aria-label={`編輯 ${t.symbol} 交易`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                        >
                          <Edit2 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(t.id)}
                          aria-label={`刪除 ${t.symbol} 交易`}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="py-12 px-6 text-center text-sm text-slate-400 dark:text-slate-500">
          {rawTrades.length === 0
            ? '目前尚無交易紀錄，點擊右上角或下方「記一筆」開始建立投資帳本。'
            : '找不到符合條件的交易紀錄。'}
        </div>
      )}
    </section>
  );
};
