import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Loader2, Search, Sparkles, X } from 'lucide-react';
import type {
  AppSettings,
  HoldingPosition,
  Market,
  TradeRecord,
  TradeType,
  TwSearchResult,
  TwSecurityType,
} from '../types/stock';
import {
  detectTwSecurityType,
  estimateTwFeeAndTax,
  formatCurrency,
  formatPercent,
  getSecurityTypeLabel,
} from '../utils/portfolioEngine';
import { apiFetch } from '../utils/apiFetch';
import { getPnlStyle } from '../utils/themeColors';

interface TradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (record: Omit<TradeRecord, 'id' | 'createdAt'>, existingId?: string) => void;
  editingTrade: TradeRecord | null;
  prefill?: { symbol?: string; name?: string; market?: Market; type?: TradeType } | null;
  holdings: HoldingPosition[];
  settings: AppSettings;
}

export const TradeModal: React.FC<TradeModalProps> = ({
  isOpen,
  onClose,
  onSave,
  editingTrade,
  prefill,
  holdings,
  settings,
}) => {
  const [type, setType] = useState<TradeType>('BUY');
  const [market, setMarket] = useState<Market>('TW');
  const [securityType, setSecurityType] = useState<TwSecurityType>('STOCK');
  const [manualSecurityType, setManualSecurityType] = useState(false);
  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [shares, setShares] = useState('');
  const [price, setPrice] = useState('');
  const [fee, setFee] = useState('0');
  const [tax, setTax] = useState('0');
  const [autoCalcFees, setAutoCalcFees] = useState(true);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  // Auto-search & live lookup state
  const [searchResults, setSearchResults] = useState<TwSearchResult[]>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [liveHintPrice, setLiveHintPrice] = useState<number | null>(null);
  const [liveHintSource, setLiveHintSource] = useState<string>('');
  const searchBoxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setSearchResults([]);
    setShowSuggestions(false);
    setLiveHintPrice(null);
    setLiveHintSource('');

    if (editingTrade) {
      setType(editingTrade.type);
      setMarket(editingTrade.market);
      setSymbol(editingTrade.symbol);
      setName(editingTrade.name);
      setSecurityType(
        editingTrade.securityType ??
          detectTwSecurityType(editingTrade.symbol, editingTrade.name)
      );
      setManualSecurityType(Boolean(editingTrade.securityType));
      setDate(editingTrade.date);
      setShares(String(editingTrade.shares));
      setPrice(String(editingTrade.price));
      setFee(String(editingTrade.fee));
      setTax(String(editingTrade.tax));
      setAutoCalcFees(false);
      setNote(editingTrade.note ?? '');
      return;
    }

    const initSymbol = prefill?.symbol ?? '';
    const initName = prefill?.name ?? '';
    const initMarket = prefill?.market ?? 'TW';
    setType(prefill?.type ?? 'BUY');
    setMarket(initMarket);
    setSymbol(initSymbol);
    setName(initName);
    setSecurityType(detectTwSecurityType(initSymbol, initName));
    setManualSecurityType(false);
    setDate(new Date().toISOString().slice(0, 10));
    setShares('');
    setPrice('');
    setFee('0');
    setTax('0');
    setAutoCalcFees(true);
    setNote('');
  }, [isOpen, editingTrade, prefill]);

  // Close suggestions on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Auto-detect ETF / Stock whenever symbol or name changes (unless manually overridden)
  useEffect(() => {
    if (market !== 'TW' || manualSecurityType) return;
    setSecurityType(detectTwSecurityType(symbol, name));
  }, [symbol, name, market, manualSecurityType]);

  // Debounced TWSE/TPEX directory search
  useEffect(() => {
    if (!isOpen || market !== 'TW' || !showSuggestions) return;
    const q = symbol.trim();
    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const res = await apiFetch(`/api/tw/search?q=${encodeURIComponent(q)}`);
        if (res.ok) {
          const data = (await res.json()) as { results?: TwSearchResult[] };
          setSearchResults(data.results ?? []);
        }
      } catch {
        // Ignore offline errors
      } finally {
        setIsSearching(false);
      }
    }, 160);

    return () => clearTimeout(timer);
  }, [symbol, market, isOpen, showSuggestions]);

  // Auto-lookup exact TW symbol when user finishes typing (e.g. 4-6 chars)
  useEffect(() => {
    if (!isOpen || market !== 'TW' || editingTrade) return;
    const clean = symbol.trim().toUpperCase();
    if (!/^[0-9A-Z]{4,6}$/.test(clean)) {
      setLiveHintPrice(null);
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(`/api/tw/lookup?symbol=${encodeURIComponent(clean)}`);
        if (!res.ok) return;
        const json = (await res.json()) as {
          found?: boolean;
          data?: {
            name?: string;
            price?: number;
            securityType?: TwSecurityType;
            source?: string;
          };
        };
        if (json.found && json.data) {
          if (json.data.name && !name.trim()) {
            setName(json.data.name);
          }
          if (json.data.securityType && !manualSecurityType) {
            setSecurityType(json.data.securityType);
          }
          if (json.data.price && json.data.price > 0) {
            setLiveHintPrice(json.data.price);
            setLiveHintSource(json.data.source ?? '即時報價');
          }
        }
      } catch {
        // Ignore offline errors
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [symbol, market, isOpen, editingTrade, name, manualSecurityType]);

  const numericShares = parseFloat(shares) || 0;
  const numericPrice = parseFloat(price) || 0;

  const feeEstimate = useMemo(
    () =>
      estimateTwFeeAndTax(
        type,
        market,
        symbol,
        numericShares,
        numericPrice,
        settings,
        securityType,
        name
      ),
    [type, market, symbol, numericShares, numericPrice, settings, securityType, name]
  );

  useEffect(() => {
    if (!autoCalcFees) return;
    setFee(String(feeEstimate.fee));
    setTax(String(feeEstimate.tax));
  }, [autoCalcFees, feeEstimate.fee, feeEstimate.tax]);

  const numericFee = parseFloat(fee) || 0;
  const numericTax = parseFloat(tax) || 0;

  const matchedHolding = useMemo(() => {
    const cleanSym = symbol.trim().toUpperCase();
    if (!cleanSym) return null;
    return (
      holdings.find((h) => h.symbol === cleanSym && h.market === market) ?? null
    );
  }, [holdings, symbol, market]);

  const preview = useMemo(() => {
    const gross = numericShares * numericPrice;
    const netOutflowOrInflow =
      type === 'BUY' ? gross + numericFee + numericTax : gross - numericFee - numericTax;

    let estRealizedPnl: number | null = null;
    let estReturnPct: number | null = null;

    if (type === 'SELL' && matchedHolding && matchedHolding.avgCost > 0 && numericShares > 0) {
      const costBasisSold = matchedHolding.avgCost * numericShares;
      estRealizedPnl = netOutflowOrInflow - costBasisSold;
      estReturnPct = costBasisSold > 0 ? (estRealizedPnl / costBasisSold) * 100 : 0;
    }

    return {
      gross,
      netOutflowOrInflow,
      estRealizedPnl,
      estReturnPct,
    };
  }, [type, numericShares, numericPrice, numericFee, numericTax, matchedHolding]);

  if (!isOpen) return null;

  const currency = market === 'US' ? 'USD' : 'TWD';
  const estPnlStyle = getPnlStyle(preview.estRealizedPnl ?? 0, settings.colorConvention);

  const handleSelectSuggestion = (item: TwSearchResult) => {
    setMarket('TW');
    setSymbol(item.code);
    setName(item.name);
    setSecurityType(item.securityType);
    setManualSecurityType(false);
    setShowSuggestions(false);
    if (item.price && item.price > 0) {
      setLiveHintPrice(item.price);
      setLiveHintSource(item.exchange === 'otc' ? '上櫃參考價' : '上市參考價');
      if (!price && type !== 'DIVIDEND') {
        setPrice(String(item.price));
      }
    }
  };

  const handleSelectQuickHolding = (h: HoldingPosition) => {
    setMarket(h.market);
    setSymbol(h.symbol);
    setName(h.name);
    setSecurityType(h.securityType);
    setManualSecurityType(false);
    setShowSuggestions(false);
    if (h.currentPrice > 0) {
      setLiveHintPrice(h.currentPrice);
      setLiveHintSource('目前市價');
      if (!price && type !== 'DIVIDEND') {
        setPrice(String(h.currentPrice));
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanSym = symbol.trim().toUpperCase();
    if (!cleanSym) {
      setError('請輸入股票代號（例如 2330 或 0050）');
      return;
    }
    if (numericShares <= 0) {
      setError(type === 'DIVIDEND' ? '請輸入參與配息股數（或填寫 1）' : '成交股數必須大於 0');
      return;
    }
    if (numericPrice <= 0) {
      setError(type === 'DIVIDEND' ? '每股股利 / 金額必須大於 0' : '成交單價必須大於 0');
      return;
    }
    if (
      type === 'SELL' &&
      !editingTrade &&
      matchedHolding &&
      numericShares > matchedHolding.shares + 0.0001
    ) {
      setError(
        `賣出股數 (${numericShares}) 不可大於目前持有股數 (${matchedHolding.shares})`
      );
      return;
    }

    onSave(
      {
        date,
        symbol: cleanSym,
        name: name.trim() || cleanSym,
        market,
        securityType: market === 'TW' ? securityType : 'STOCK',
        type,
        shares: numericShares,
        price: numericPrice,
        fee: Math.max(0, numericFee),
        tax: Math.max(0, numericTax),
        note: note.trim() || undefined,
      },
      editingTrade?.id
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-xs p-0 md:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="trade-modal-title"
        className="w-full md:max-w-lg max-h-[92dvh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-slate-900 border-t md:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag Handle (Mobile) */}
        <div className="pt-3 pb-1 md:hidden shrink-0">
          <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <h2
            id="trade-modal-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            {editingTrade ? '編輯交易紀錄' : '新增股票交易'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSubmit} className="overflow-y-auto px-6 py-5 space-y-5">
          {/* Trade Type Segmented Control */}
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              交易類型
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              {(
                [
                  { id: 'BUY', label: '買入' },
                  { id: 'SELL', label: '賣出' },
                  { id: 'DIVIDEND', label: '現金股息' },
                ] as { id: TradeType; label: string }[]
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setType(item.id)}
                  className={`min-h-[42px] rounded-lg text-sm font-semibold transition whitespace-nowrap ${
                    type === item.id
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {/* Quick-Pick Existing Holdings */}
          {!editingTrade && holdings.length > 0 && (
            <div>
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                快速帶入現有持股
              </span>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {holdings.map((h) => {
                  const active = symbol.toUpperCase() === h.symbol && market === h.market;
                  return (
                    <button
                      key={`${h.market}:${h.symbol}`}
                      type="button"
                      onClick={() => handleSelectQuickHolding(h)}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl border text-xs font-medium transition whitespace-nowrap shrink-0 ${
                        active
                          ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <span className="font-mono-num font-semibold">{h.symbol}</span>{' '}
                      {h.name !== h.symbol ? h.name : ''}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Market + Date */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                市場別
              </label>
              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setMarket('TW')}
                  className={`min-h-[40px] rounded-lg text-sm font-medium transition ${
                    market === 'TW'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  台股 TWD
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMarket('US');
                    setShowSuggestions(false);
                  }}
                  className={`min-h-[40px] rounded-lg text-sm font-medium transition ${
                    market === 'US'
                      ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  美股 USD
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="trade-date"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
              >
                交易日期
              </label>
              <input
                id="trade-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                required
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base font-mono-num text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
              />
            </div>
          </div>

          {/* Symbol (with TWSE/TPEX Auto-Search) & Name */}
          <div ref={searchBoxRef} className="relative">
            <div className="grid grid-cols-5 gap-3">
              <div className="col-span-2">
                <label
                  htmlFor="trade-symbol"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
                >
                  {market === 'TW' ? '代號 / 搜尋' : '股票代號'}
                </label>
                <div className="relative">
                  <input
                    id="trade-symbol"
                    type="text"
                    autoComplete="off"
                    value={symbol}
                    onFocus={() => {
                      if (market === 'TW') setShowSuggestions(true);
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSymbol(val.toUpperCase());
                      if (market === 'TW') {
                        setShowSuggestions(true);
                        if (!editingTrade) setName('');
                      }
                    }}
                    placeholder={market === 'TW' ? '2330 或 台積' : 'AAPL'}
                    required
                    className="w-full min-h-[48px] pl-3.5 pr-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base font-mono-num font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
                  />
                  <div className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
                    {isSearching ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Search className="w-4 h-4" />
                    )}
                  </div>
                </div>
              </div>
              <div className="col-span-3">
                <label
                  htmlFor="trade-name"
                  className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
                >
                  股票名稱（自動帶入）
                </label>
                <input
                  id="trade-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={market === 'TW' ? '自動帶入台股名稱' : 'Apple Inc.'}
                  className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
                />
              </div>
            </div>

            {/* Autocomplete Dropdown */}
            {market === 'TW' && showSuggestions && searchResults.length > 0 && (
              <div className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 max-h-60 overflow-y-auto rounded-2xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-xl divide-y divide-slate-100 dark:divide-slate-700/70">
                {searchResults.map((item) => (
                  <button
                    key={`${item.exchange}-${item.code}`}
                    type="button"
                    onClick={() => handleSelectSuggestion(item)}
                    className="w-full min-h-[48px] px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-slate-700/60 transition"
                  >
                    <div className="min-w-0">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono-num font-bold text-sm text-slate-900 dark:text-white">
                          {item.code}
                        </span>
                        <span className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
                          {item.name}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.exchange === 'otc' ? '上櫃' : '上市'} ·{' '}
                        {getSecurityTypeLabel(item.securityType)}
                      </div>
                    </div>
                    {item.price !== null && (
                      <div className="text-right shrink-0 font-mono-num">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">
                          NT${item.price.toLocaleString('en-US')}
                        </div>
                        <div className="text-[11px] text-slate-400">參考價</div>
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* TW Security Type & Fee/Tax Rule Selector */}
          {market === 'TW' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  標的類別與稅費規則
                </label>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-num">
                  手續費 {feeEstimate.feeRatePct.toFixed(4)}% (低消 NT${feeEstimate.minFee})
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    { id: 'STOCK', label: '一般股 · 稅0.3%' },
                    { id: 'ETF', label: '股票ETF · 稅0.1%' },
                    { id: 'BOND_ETF', label: '債券ETF · 免稅' },
                  ] as { id: TwSecurityType; label: string }[]
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSecurityType(item.id);
                      setManualSecurityType(true);
                    }}
                    className={`min-h-[38px] px-1.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                      securityType === item.id
                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs font-semibold'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Shares & Price */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="trade-shares"
                  className="text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  {type === 'DIVIDEND' ? '參與配息股數' : '成交股數'}
                </label>
                {matchedHolding && type === 'SELL' && (
                  <button
                    type="button"
                    onClick={() => setShares(String(matchedHolding.shares))}
                    className="text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    全部 ({matchedHolding.shares})
                  </button>
                )}
              </div>
              <input
                id="trade-shares"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={shares}
                onChange={(e) => setShares(e.target.value)}
                placeholder="1000"
                required
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base font-mono-num text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="trade-price"
                  className="text-xs font-medium text-slate-500 dark:text-slate-400"
                >
                  {type === 'DIVIDEND'
                    ? `每股配息 (${currency})`
                    : `成交單價 (${currency})`}
                </label>
                {liveHintPrice !== null && type !== 'DIVIDEND' && (
                  <button
                    type="button"
                    onClick={() => setPrice(String(liveHintPrice))}
                    className="inline-flex items-center gap-1 text-xs font-medium text-sky-600 dark:text-sky-400 hover:underline font-mono-num"
                    title={liveHintSource}
                  >
                    <Sparkles className="w-3 h-3" />
                    現價 {liveHintPrice}
                  </button>
                )}
              </div>
              <input
                id="trade-price"
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder={market === 'TW' ? '100.5' : '142.50'}
                required
                className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base font-mono-num text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
              />
            </div>
          </div>

          {/* Fee & Tax */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                交易成本明細
              </span>
              {market === 'TW' && type !== 'DIVIDEND' && (
                <button
                  type="button"
                  onClick={() => setAutoCalcFees((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                >
                  <Calculator className="w-3.5 h-3.5" />
                  {autoCalcFees
                    ? `自動試算 (${
                        securityType === 'STOCK'
                          ? `${(settings.twFeeDiscount * 10).toFixed(1)} 折`
                          : `ETF ${(settings.twEtfFeeDiscount * 10).toFixed(1)} 折`
                      })`
                    : '切換為自動試算'}
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="trade-fee"
                  className="block text-[11px] text-slate-400 dark:text-slate-500 mb-1"
                >
                  手續費 ({currency})
                </label>
                <input
                  id="trade-fee"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={fee}
                  onChange={(e) => {
                    setAutoCalcFees(false);
                    setFee(e.target.value);
                  }}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base font-mono-num text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
                />
              </div>
              <div>
                <label
                  htmlFor="trade-tax"
                  className="block text-[11px] text-slate-400 dark:text-slate-500 mb-1"
                >
                  {type === 'DIVIDEND'
                    ? `二代健保 / 預扣稅 (${currency})`
                    : `交易稅 (${currency}${
                        market === 'TW' && type === 'SELL'
                          ? ` · ${feeEstimate.taxRatePct.toFixed(1)}%`
                          : ''
                      })`}
                </label>
                <input
                  id="trade-tax"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={tax}
                  onChange={(e) => {
                    setAutoCalcFees(false);
                    setTax(e.target.value);
                  }}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base font-mono-num text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
                />
              </div>
            </div>
          </div>

          {/* Note */}
          <div>
            <label
              htmlFor="trade-note"
              className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
            >
              備註（選填）
            </label>
            <input
              id="trade-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：定期定額、零股加碼、停利減碼"
              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
            />
          </div>

          {/* Live Calculation Summary */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-4 space-y-2 border border-slate-200/70 dark:border-slate-700/70">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>成交總金額</span>
              <span className="font-mono-num font-medium text-slate-800 dark:text-slate-200">
                {formatCurrency(preview.gross, currency, {
                  decimals: currency === 'USD' ? 2 : 0,
                })}
              </span>
            </div>
            <div className="flex items-center justify-between text-sm font-semibold text-slate-900 dark:text-white">
              <span>{type === 'BUY' ? '總投入淨額（含稅費）' : '實收淨額（扣稅費）'}</span>
              <span className="font-mono-num">
                {formatCurrency(preview.netOutflowOrInflow, currency, {
                  decimals: currency === 'USD' ? 2 : 0,
                })}
              </span>
            </div>
            {preview.estRealizedPnl !== null && preview.estReturnPct !== null && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between text-sm">
                <span className="text-slate-600 dark:text-slate-300">
                  預估本次已實現損益
                </span>
                <span className={`font-mono-num font-bold ${estPnlStyle.text}`}>
                  {formatCurrency(preview.estRealizedPnl, currency, {
                    signed: true,
                    decimals: currency === 'USD' ? 2 : 0,
                  })}{' '}
                  ({formatPercent(preview.estReturnPct)})
                </span>
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-4 py-3 text-sm text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          {/* Submit */}
          <div className="pt-1 pb-safe flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              取消
            </button>
            <button
              type="submit"
              className="flex-2 min-h-[48px] px-6 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 active:scale-[0.98] transition"
            >
              {editingTrade ? '儲存變更' : '儲存交易紀錄'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
