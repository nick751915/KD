import React, { useEffect, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  BellOff,
  CheckCheck,
  LineChart,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ColorConvention,
  HoldingPosition,
  Market,
  TradeType,
} from '../types/stock';
import { formatCurrency } from '../utils/portfolioEngine';
import {
  type AlertChannelConfig,
  type AlertRuleCondition,
  type HoldingScanSummary,
  type PriceAlertRule,
  type TriggeredAlert,
  dispatchSystemNotification,
} from '../utils/signalEngine';

interface SignalAlertsModalProps {
  isOpen: boolean;
  onClose: () => void;
  holdings: HoldingPosition[];
  marketPrices: Record<string, number>;
  colorConvention: ColorConvention;
  config: AlertChannelConfig;
  onUpdateConfig: (next: AlertChannelConfig) => void;
  rules: PriceAlertRule[];
  onAddRule: (rule: Omit<PriceAlertRule, 'id' | 'createdAt'>) => void;
  onToggleRule: (id: string) => void;
  onDeleteRule: (id: string) => void;
  alerts: TriggeredAlert[];
  scanSummaries: HoldingScanSummary[];
  isScanning: boolean;
  lastScannedAt: string | null;
  onScanNow: () => void;
  onMarkAllRead: () => void;
  onMarkRead: (id: string) => void;
  onClearAlerts: () => void;
  onJumpToChart: (symbol: string) => void;
  onQuickTrade: (prefill: {
    symbol: string;
    name: string;
    market: Market;
    type: TradeType;
  }) => void;
}

type ModalTab = 'SCAN' | 'RULES' | 'SETTINGS';

function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

function isStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export const SignalAlertsModal: React.FC<SignalAlertsModalProps> = ({
  isOpen,
  onClose,
  holdings,
  marketPrices,
  colorConvention,
  config,
  onUpdateConfig,
  rules,
  onAddRule,
  onToggleRule,
  onDeleteRule,
  alerts,
  scanSummaries,
  isScanning,
  lastScannedAt,
  onScanNow,
  onMarkAllRead,
  onMarkRead,
  onClearAlerts,
  onJumpToChart,
  onQuickTrade,
}) => {
  const [activeTab, setActiveTab] = useState<ModalTab>('SCAN');
  const [selectedHoldingKey, setSelectedHoldingKey] = useState<string>(() =>
    holdings[0] ? `${holdings[0].market}:${holdings[0].symbol}` : ''
  );
  const [ruleCondition, setRuleCondition] =
    useState<AlertRuleCondition>('ABOVE_PRICE');
  const [rulePriceInput, setRulePriceInput] = useState<string>('');
  const [ruleError, setRuleError] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<
    NotificationPermission | 'unsupported'
  >(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return 'unsupported';
    }
    return Notification.permission;
  });
  const [testNoticeStatus, setTestNoticeStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermissionState(Notification.permission);
    }
    if (
      holdings.length > 0 &&
      !holdings.some((h) => `${h.market}:${h.symbol}` === selectedHoldingKey)
    ) {
      setSelectedHoldingKey(`${holdings[0].market}:${holdings[0].symbol}`);
    }
  }, [isOpen, holdings, selectedHoldingKey]);

  if (!isOpen) return null;

  const isTwColor = colorConvention === 'TW';
  const bullColorClass = isTwColor
    ? 'text-rose-600 dark:text-rose-400'
    : 'text-emerald-600 dark:text-emerald-400';
  const bearColorClass = isTwColor
    ? 'text-emerald-600 dark:text-emerald-400'
    : 'text-rose-600 dark:text-rose-400';

  const unreadCount = alerts.filter((a) => !a.read).length;
  const iosNeedsInstall = isIosDevice() && !isStandalonePwa();

  const handleRequestPermission = async () => {
    setTestNoticeStatus(null);
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermissionState('unsupported');
      setTestNoticeStatus('此瀏覽器目前不支援系統推播通知。');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setPermissionState(result);
      if (result === 'granted') {
        onUpdateConfig({ ...config, pushEnabled: true });
        await dispatchSystemNotification(
          'StockLedger 買賣點通知已啟用',
          '當持股出現 KD / 龍虎線買賣點或觸及目標價時，將為您發送提醒。',
          'stockledger-perm-ok'
        );
        setTestNoticeStatus('已成功授權並啟用系統推播通知。');
      } else if (result === 'denied') {
        setTestNoticeStatus('通知權限已被封鎖，請至瀏覽器或系統設定重新允許。');
      } else {
        setTestNoticeStatus('尚未授予通知權限，仍可使用頁內提醒橫幅。');
      }
    } catch {
      setTestNoticeStatus('無法向系統請求推播權限，請確認執行環境。');
    }
  };

  const handleSendTestPush = async () => {
    setTestNoticeStatus(null);
    if (permissionState !== 'granted') {
      await handleRequestPermission();
      return;
    }
    const sample = holdings[0];
    const ok = await dispatchSystemNotification(
      sample
        ? `測試提醒：${sample.symbol} ${sample.name}`
        : 'StockLedger 測試買賣提醒',
      sample
        ? `目前市價 ${sample.currentPrice.toFixed(2)}｜買賣點掃描與到價通知運作正常。`
        : '買賣點掃描與到價通知系統運作正常。',
      `stockledger-test-${Date.now()}`
    );
    setTestNoticeStatus(
      ok
        ? '已發送測試通知，請查看裝置通知中心。'
        : '發送系統通知失敗，請確認裝置「勿擾模式」與瀏覽器通知權限。'
    );
  };

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    setRuleError(null);
    const targetHolding = holdings.find(
      (h) => `${h.market}:${h.symbol}` === selectedHoldingKey
    );
    if (!targetHolding) {
      setRuleError('請先建立至少一筆持股後再新增到價提醒。');
      return;
    }
    const price = parseFloat(rulePriceInput);
    if (!Number.isFinite(price) || price <= 0) {
      setRuleError('請輸入大於 0 的有效目標價格。');
      return;
    }
    onAddRule({
      symbol: targetHolding.symbol,
      name: targetHolding.name,
      market: targetHolding.market,
      condition: ruleCondition,
      targetPrice: price,
      enabled: true,
    });
    setRulePriceInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-xs p-0 md:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="signal-alerts-modal-title"
        className="w-full md:max-w-2xl max-h-[90dvh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-slate-900 border-t md:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-3 pb-1 md:hidden shrink-0">
          <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Bell className="w-5 h-5 text-slate-900 dark:text-white shrink-0" />
            <div>
              <h2
                id="signal-alerts-modal-title"
                className="text-lg font-semibold text-slate-900 dark:text-white"
              >
                買賣點提醒中心
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                {unreadCount > 0 ? `${unreadCount} 則未讀提醒` : '目前無未讀提醒'}
                {lastScannedAt ? ` · 上次掃描 ${lastScannedAt}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉買賣點提醒中心"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-navigation tabs */}
        <div className="px-6 pt-3 pb-2 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('SCAN')}
              className={`min-h-[38px] px-3 rounded-lg text-xs sm:text-sm font-medium transition whitespace-nowrap ${
                activeTab === 'SCAN'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              買賣訊號掃描
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('RULES')}
              className={`min-h-[38px] px-3 rounded-lg text-xs sm:text-sm font-medium transition whitespace-nowrap ${
                activeTab === 'RULES'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              到價通知 ({rules.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('SETTINGS')}
              className={`min-h-[38px] px-3 rounded-lg text-xs sm:text-sm font-medium transition whitespace-nowrap ${
                activeTab === 'SETTINGS'
                  ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              推播與設定
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto px-6 py-5 space-y-6 pb-safe">
          {activeTab === 'SCAN' && (
            <>
              {/* Scan Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({ ...config, scanMode: 'PRO' })
                      }
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                        config.scanMode === 'PRO'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      短線操盤
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({ ...config, scanMode: 'KEY' })
                      }
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                        config.scanMode === 'KEY'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      龍虎關鍵
                    </button>
                  </div>

                  <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({ ...config, scanInterval: '1d' })
                      }
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                        config.scanInterval === '1d'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      日 K
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({ ...config, scanInterval: '1wk' })
                      }
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium transition whitespace-nowrap ${
                        config.scanInterval === '1wk'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      週 K
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onScanNow}
                  disabled={isScanning || holdings.length === 0}
                  className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-50 inline-flex items-center gap-1.5 transition whitespace-nowrap"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`}
                  />
                  {isScanning ? '掃描中...' : '立即掃描持股'}
                </button>
              </div>

              {/* Per-Holding Latest Scan Status */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  持股技術狀態即時偵測
                </h3>
                {holdings.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    目前無持股部位，新增交易後即可自動追蹤買賣點。
                  </div>
                ) : scanSummaries.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
                    {isScanning
                      ? '正在抓取持股 K 線與計算龍虎 KD 買賣點...'
                      : '尚未掃描，點擊上方「立即掃描持股」即可取得即時買賣點狀態。'}
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {scanSummaries.map((item) => {
                      const sig = item.latestSignal;
                      const isBuy = sig?.action === 'BUY';
                      const isStop = sig?.tier === 'STOP_LOSS';
                      const currency = item.market === 'US' ? 'USD' : 'TWD';
                      return (
                        <div
                          key={`${item.market}:${item.symbol}`}
                          className="p-4 bg-white dark:bg-slate-900 space-y-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-baseline gap-2 min-w-0">
                              <span className="text-sm font-bold font-mono-num text-slate-900 dark:text-white">
                                {item.symbol}
                              </span>
                              <span className="text-sm font-medium text-slate-700 dark:text-slate-200 truncate">
                                {item.name}
                              </span>
                              <span className="text-xs font-mono-num text-slate-400">
                                {item.latestDate}
                              </span>
                            </div>
                            <div className="text-sm font-bold font-mono-num text-slate-900 dark:text-white">
                              {formatCurrency(item.latestClose, currency, {
                                decimals: 2,
                              })}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono-num text-slate-500 dark:text-slate-400">
                            <span>K {item.k.toFixed(1)}</span>
                            <span>D {item.d.toFixed(1)}</span>
                            <span>J {item.j.toFixed(1)}</span>
                            <span aria-hidden="true">·</span>
                            <span>龍 {item.dragonPrice.toFixed(2)}</span>
                            <span>虎 {item.tigerPrice.toFixed(2)}</span>
                            {item.openStopPrice && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-amber-600 dark:text-amber-400">
                                  停損 {item.openStopPrice.toFixed(2)}
                                </span>
                              </>
                            )}
                          </div>

                          {sig ? (
                            <div className="flex items-start justify-between gap-3 pt-1">
                              <div className="text-xs space-y-0.5">
                                <div
                                  className={`inline-flex items-center gap-1 font-semibold ${
                                    isStop
                                      ? 'text-amber-600 dark:text-amber-400'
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
                                  <span>
                                    {item.isLatestBarSignal
                                      ? `最新訊號：${sig.title}`
                                      : `近期訊號 (${sig.date.slice(5)})：${sig.title}`}
                                  </span>
                                </div>
                                <p className="text-slate-500 dark:text-slate-400">
                                  {sig.reason}
                                </p>
                              </div>
                            </div>
                          ) : (
                            <div className="text-xs text-slate-500 dark:text-slate-400">
                              {item.proximityNote ?? '近期無明確買賣交叉訊號，持續觀察中'}
                            </div>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                onJumpToChart(item.symbol);
                                onClose();
                              }}
                              className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition"
                            >
                              <LineChart className="w-3.5 h-3.5" />
                              看 KD 圖表
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onQuickTrade({
                                  symbol: item.symbol,
                                  name: item.name,
                                  market: item.market,
                                  type: isBuy || !sig ? 'BUY' : 'SELL',
                                });
                              }}
                              className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                            >
                              {isBuy || !sig ? '快速記買進' : '快速記賣出'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Triggered Alert History */}
              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    提醒通知紀錄 ({alerts.length})
                  </h3>
                  {alerts.length > 0 && (
                    <div className="flex items-center gap-3">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={onMarkAllRead}
                          className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white inline-flex items-center gap-1"
                        >
                          <CheckCheck className="w-3.5 h-3.5" />
                          全部已讀
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onClearAlerts}
                        className="text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline"
                      >
                        清除紀錄
                      </button>
                    </div>
                  )}
                </div>

                {alerts.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-5 text-center text-xs text-slate-400 dark:text-slate-500">
                    尚無觸發的買賣點或到價提醒紀錄。
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {alerts.map((al) => {
                      const isBuy = al.action === 'BUY';
                      const isSell = al.action === 'SELL';
                      const isStop = al.action === 'STOP';
                      return (
                        <div
                          key={al.id}
                          onClick={() => {
                            if (!al.read) onMarkRead(al.id);
                          }}
                          className={`p-3.5 transition ${
                            !al.read
                              ? 'bg-slate-50 dark:bg-slate-800/60'
                              : 'bg-white dark:bg-slate-900'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span
                                  className={`inline-flex items-center gap-1 font-semibold ${
                                    isStop
                                      ? 'text-amber-600 dark:text-amber-400'
                                      : isBuy
                                        ? bullColorClass
                                        : isSell
                                          ? bearColorClass
                                          : 'text-sky-600 dark:text-sky-400'
                                  }`}
                                >
                                  {isStop ? (
                                    <ShieldAlert className="w-3.5 h-3.5" />
                                  ) : isBuy ? (
                                    <ArrowUpRight className="w-3.5 h-3.5" />
                                  ) : isSell ? (
                                    <ArrowDownRight className="w-3.5 h-3.5" />
                                  ) : (
                                    <Bell className="w-3.5 h-3.5" />
                                  )}
                                  {al.title}
                                </span>
                                {!al.read && (
                                  <span className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                                    · 未讀
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed font-mono-num">
                                {al.message}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!al.read) onMarkRead(al.id);
                                onJumpToChart(al.symbol);
                                onClose();
                              }}
                              className="shrink-0 min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              看圖表
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}

          {activeTab === 'RULES' && (
            <div className="space-y-5">
              <form
                onSubmit={handleCreateRule}
                className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/70 dark:bg-slate-800/40"
              >
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  新增自訂到價提醒（即時比對最新股價）
                </div>
                {holdings.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    請先建立一筆持股交易後再設定到價提醒。
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-5">
                      <select
                        aria-label="選擇提醒標的"
                        value={selectedHoldingKey}
                        onChange={(e) => setSelectedHoldingKey(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none"
                      >
                        {holdings.map((h) => (
                          <option
                            key={`${h.market}:${h.symbol}`}
                            value={`${h.market}:${h.symbol}`}
                          >
                            {h.symbol} {h.name} (現價 {h.currentPrice.toFixed(2)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <select
                        aria-label="選擇觸發條件"
                        value={ruleCondition}
                        onChange={(e) =>
                          setRuleCondition(e.target.value as AlertRuleCondition)
                        }
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none"
                      >
                        <option value="ABOVE_PRICE">漲破 &ge;</option>
                        <option value="BELOW_PRICE">跌破 &le;</option>
                      </select>
                    </div>
                    <div className="sm:col-span-4 flex gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        placeholder="目標價格"
                        value={rulePriceInput}
                        onChange={(e) => setRulePriceInput(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-sm font-mono-num text-slate-900 dark:text-white focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="min-h-[44px] px-3.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4" />
                        新增
                      </button>
                    </div>
                  </div>
                )}
                {ruleError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">
                    {ruleError}
                  </p>
                )}
              </form>

              <div className="space-y-2">
                <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  已設定的到價規則
                </h3>
                {rules.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center text-xs text-slate-400 dark:text-slate-500">
                    尚未設定任何目標價提醒規則，您可設定停利點（如龍線壓力價）或加碼點（如虎線支撐價）。
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                    {rules.map((r) => {
                      const key = `${r.market}:${r.symbol}`;
                      const live =
                        marketPrices[key] ??
                        holdings.find(
                          (h) => h.symbol === r.symbol && h.market === r.market
                        )?.currentPrice ??
                        0;
                      const diffPct =
                        live > 0 ? ((r.targetPrice - live) / live) * 100 : null;
                      const isHit =
                        live > 0 &&
                        (r.condition === 'ABOVE_PRICE'
                          ? live >= r.targetPrice
                          : live <= r.targetPrice);
                      return (
                        <div
                          key={r.id}
                          className="p-3.5 flex items-center justify-between gap-3 bg-white dark:bg-slate-900"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white font-mono-num">
                              <span>
                                {r.symbol} {r.name}
                              </span>
                              <span
                                className={
                                  r.condition === 'ABOVE_PRICE'
                                    ? bullColorClass
                                    : bearColorClass
                                }
                              >
                                {r.condition === 'ABOVE_PRICE' ? '漲破 ≥' : '跌破 ≤'}{' '}
                                {r.targetPrice.toFixed(2)}
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                              {live > 0
                                ? `現價 ${live.toFixed(2)} · 距目標 ${
                                    diffPct !== null
                                      ? `${diffPct >= 0 ? '+' : ''}${diffPct.toFixed(2)}%`
                                      : '--'
                                  }`
                                : '尚無即時現價'}
                              {isHit ? ' · 已達標' : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => onToggleRule(r.id)}
                              className={`min-h-[36px] px-3 rounded-lg border text-xs font-medium transition ${
                                r.enabled
                                  ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900'
                                  : 'border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {r.enabled ? '啟用中' : '已暫停'}
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteRule(r.id)}
                              aria-label="刪除提醒規則"
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'SETTINGS' && (
            <div className="space-y-4">
              {/* Auto-scan toggle */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    自動掃描持股買賣點
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    開啟 App 或更新最新股價時，自動比對 KD / 龍虎線買賣訊號並產生提醒。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig({
                      ...config,
                      autoScanSignals: !config.autoScanSignals,
                    })
                  }
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold shrink-0 transition ${
                    config.autoScanSignals
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {config.autoScanSignals ? '已開啟' : '已關閉'}
                </button>
              </div>

              {/* Dragon/Tiger proximity toggle */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    天龍地虎支撐壓力預警
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    當股價進入龍線高檔壓力區或回測虎線低檔支撐區（1.5% 內）時提前提醒觀察。
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateConfig({
                      ...config,
                      notifyDragonTigerProximity:
                        !config.notifyDragonTigerProximity,
                    })
                  }
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold shrink-0 transition ${
                    config.notifyDragonTigerProximity
                      ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                      : 'border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {config.notifyDragonTigerProximity ? '已開啟' : '已關閉'}
                </button>
              </div>

              {/* System / iOS PWA Push Notification Card */}
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                      {permissionState === 'granted' && config.pushEnabled ? (
                        <Bell className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <BellOff className="w-4 h-4 text-slate-400" />
                      )}
                      <span>系統推播通知（瀏覽器 / iOS 主畫面 App）</span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      目前權限狀態：
                      <strong className="text-slate-800 dark:text-slate-200 ml-1">
                        {permissionState === 'granted'
                          ? '已授權'
                          : permissionState === 'denied'
                            ? '已封鎖'
                            : permissionState === 'unsupported'
                              ? '目前環境不支援'
                              : '尚未授權'}
                      </strong>
                    </p>
                  </div>

                  {permissionState === 'granted' && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateConfig({
                          ...config,
                          pushEnabled: !config.pushEnabled,
                        })
                      }
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold shrink-0 transition ${
                        config.pushEnabled
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                          : 'border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {config.pushEnabled ? '推播開啟中' : '推播已靜音'}
                    </button>
                  )}
                </div>

                {iosNeedsInstall && (
                  <p className="text-xs text-amber-700 dark:text-amber-300 leading-relaxed">
                    提示：iPhone / iPad Safari 需於 iOS 16.4 以上版本，點擊「分享 → 加入主畫面」並從主畫面圖示開啟後，系統才允許接收 App 推播通知；在此之前仍會即時顯示頁內提醒橫幅。
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  {permissionState !== 'granted' &&
                    permissionState !== 'unsupported' && (
                      <button
                        type="button"
                        onClick={() => void handleRequestPermission()}
                        className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition"
                      >
                        授權系統推播通知
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => void handleSendTestPush()}
                    className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
                  >
                    發送測試通知
                  </button>
                </div>

                {testNoticeStatus && (
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    {testNoticeStatus}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
