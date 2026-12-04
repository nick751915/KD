import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  BarChart2,
  Bell,
  Briefcase,
  LayoutGrid,
  ListOrdered,
  Lock,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  Sun,
  X,
} from 'lucide-react';
import { CostAnalysisModal } from './components/CostAnalysisModal';
import { HoldingsList } from './components/HoldingsList';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PortfolioCharts } from './components/PortfolioCharts';
import { PWAInstallButton } from './components/PWAInstallButton';
import { SettingsModal } from './components/SettingsModal';
import { SignalAlertsModal } from './components/SignalAlertsModal';
import { TradeLedger } from './components/TradeLedger';
import { TradeModal } from './components/TradeModal';
import type {
  AppSettings,
  Market,
  QuoteMeta,
  TradeRecord,
  TradeType,
} from './types/stock';
import {
  computePortfolio,
  formatCurrency,
  formatPercent,
} from './utils/portfolioEngine';
import {
  type AlertChannelConfig,
  type HoldingScanSummary,
  type KDBar,
  type PriceAlertRule,
  type TriggeredAlert,
  dispatchSystemNotification,
  evaluateHoldingSignals,
  evaluatePriceRules,
} from './utils/signalEngine';
import {
  AUTH_REQUIRED_EVENT,
  apiFetch,
  setStoredPasscode,
} from './utils/apiFetch';
import { getPnlStyle } from './utils/themeColors';

type ActiveTab = 'overview' | 'holdings' | 'charts' | 'ledger';

const STORAGE_KEYS = {
  TRADES: 'stockledger_trades',
  PRICES: 'stockledger_prices',
  QUOTE_META: 'stockledger_quotemeta',
  SETTINGS: 'stockledger_settings',
  ALERT_CONFIG: 'stockledger_alert_config',
  ALERT_RULES: 'stockledger_alert_rules',
  TRIGGERED_ALERTS: 'stockledger_triggered_alerts',
  LOCAL_INITIALIZED: 'stockledger_local_initialized',
};

const DEFAULT_ALERT_CONFIG: AlertChannelConfig = {
  autoScanSignals: true,
  scanInterval: '1d',
  scanMode: 'PRO',
  pushEnabled: true,
  notifyDragonTigerProximity: true,
};

function isCompatibleShape<T>(value: unknown, fallback: T): value is T {
  if (value === null || value === undefined) return false;
  if (Array.isArray(fallback)) return Array.isArray(value);
  if (typeof fallback === 'object') {
    return typeof value === 'object' && !Array.isArray(value);
  }
  return typeof value === typeof fallback;
}

function loadWithMigration<T>(
  permanentKey: string,
  legacyKey: string,
  fallback: T
): T {
  try {
    const raw = localStorage.getItem(permanentKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (isCompatibleShape(parsed, fallback)) return parsed;
    }

    const legacyRaw = localStorage.getItem(legacyKey);
    if (legacyRaw) {
      const parsedLegacy = JSON.parse(legacyRaw);
      if (isCompatibleShape(parsedLegacy, fallback)) {
        localStorage.setItem(permanentKey, legacyRaw);
        return parsedLegacy;
      }
    }
    return fallback;
  } catch {
    return fallback;
  }
}

const DEFAULT_SETTINGS: AppSettings = {
  usdToTwd: 32.5,
  colorConvention: 'TW',
  twFeeDiscount: 0.28,
  twEtfFeeDiscount: 0.28,
  twMinFee: 20,
  twEtfMinFee: 1,
  autoSyncQuotes: true,
  theme: 'light',
};

const BASELINE_00947_TRADES: TradeRecord[] = [
  {
    id: 'init-00947',
    date: '2026-11-14',
    symbol: '00947',
    name: '台新臺灣IC設計',
    market: 'TW',
    securityType: 'ETF',
    type: 'BUY',
    shares: 18000,
    price: 30,
    fee: 0,
    tax: 0,
    note: '初始持股（18張，平均成本 30 元）',
    createdAt: 1794650000000,
  },
];

const BASELINE_00947_PRICES: Record<string, number> = {
  'TW:00947': 31.3,
};

export default function App() {
  const [trades, setTrades] = useState<TradeRecord[]>(() =>
    loadWithMigration(STORAGE_KEYS.TRADES, 'stockledger_trades_v3', BASELINE_00947_TRADES)
  );
  const [marketPrices, setMarketPrices] = useState<Record<string, number>>(() =>
    loadWithMigration(STORAGE_KEYS.PRICES, 'stockledger_prices_v3', BASELINE_00947_PRICES)
  );
  const [quoteMeta, setQuoteMeta] = useState<Record<string, QuoteMeta>>(() =>
    loadWithMigration(STORAGE_KEYS.QUOTE_META, 'stockledger_quotemeta_v3', {})
  );
  const [settings, setSettings] = useState<AppSettings>(() => ({
    ...DEFAULT_SETTINGS,
    ...loadWithMigration<Partial<AppSettings>>(
      STORAGE_KEYS.SETTINGS,
      'stockledger_settings_v3',
      {}
    ),
  }));

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [isTradeModalOpen, setIsTradeModalOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [costAnalysisTarget, setCostAnalysisTarget] = useState<{
    symbol: string;
    market: Market;
  } | null>(null);
  const [editingTrade, setEditingTrade] = useState<TradeRecord | null>(null);
  const [tradePrefill, setTradePrefill] = useState<{
    symbol?: string;
    name?: string;
    market?: Market;
    type?: TradeType;
  } | null>(null);
  const [isSyncingQuotes, setIsSyncingQuotes] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [alertConfig, setAlertConfig] = useState<AlertChannelConfig>(() => ({
    ...DEFAULT_ALERT_CONFIG,
    ...loadWithMigration<Partial<AlertChannelConfig>>(
      STORAGE_KEYS.ALERT_CONFIG,
      STORAGE_KEYS.ALERT_CONFIG,
      {}
    ),
  }));
  const [alertRules, setAlertRules] = useState<PriceAlertRule[]>(() =>
    loadWithMigration(STORAGE_KEYS.ALERT_RULES, STORAGE_KEYS.ALERT_RULES, [])
  );
  const [triggeredAlerts, setTriggeredAlerts] = useState<TriggeredAlert[]>(() =>
    loadWithMigration(
      STORAGE_KEYS.TRIGGERED_ALERTS,
      STORAGE_KEYS.TRIGGERED_ALERTS,
      []
    )
  );
  const [scanSummaries, setScanSummaries] = useState<HoldingScanSummary[]>([]);
  const [isAlertsOpen, setIsAlertsOpen] = useState(false);
  const [isScanningAlerts, setIsScanningAlerts] = useState(false);
  const [lastScannedAt, setLastScannedAt] = useState<string | null>(null);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(true);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [isVerifyingPasscode, setIsVerifyingPasscode] = useState(false);
  const knownAlertIdsRef = useRef<Set<string>>(
    new Set(triggeredAlerts.map((a) => a.id))
  );
  const didInitialSync = useRef(false);
  const didInitialAlertScan = useRef(false);
  const hasHydratedServer = useRef(false);

  // Listen for 401 responses from any API call
  useEffect(() => {
    const onAuthReq = () => {
      setAuthRequired(true);
      setIsAuthenticated(false);
    };
    window.addEventListener(AUTH_REQUIRED_EVENT, onAuthReq);
    return () => window.removeEventListener(AUTH_REQUIRED_EVENT, onAuthReq);
  }, []);

  // Check optional server passcode lock status + single-device localStorage-first hydration
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const authRes = await apiFetch('/api/auth/status');
        if (authRes.ok) {
          const authJson = (await authRes.json()) as {
            required?: boolean;
            authenticated?: boolean;
          };
          if (!cancelled) {
            const reqAuth = Boolean(authJson.required);
            const okAuth = authJson.authenticated !== false;
            setAuthRequired(reqAuth);
            setIsAuthenticated(okAuth);
            setAuthChecked(true);
            if (reqAuth && !okAuth) {
              hasHydratedServer.current = true;
              return;
            }
          }
        } else {
          if (!cancelled) setAuthChecked(true);
        }
      } catch {
        if (!cancelled) setAuthChecked(true);
      }

      // Single-Device Local-First Rule:
      // If this device already has localStorage data initialized, NEVER let a restarted/empty/stale server overwrite it.
      let hasLocalState = false;
      try {
        hasLocalState =
          localStorage.getItem(STORAGE_KEYS.LOCAL_INITIALIZED) === '1' ||
          localStorage.getItem(STORAGE_KEYS.TRADES) !== null;
      } catch {
        hasLocalState = false;
      }

      if (hasLocalState) {
        try {
          localStorage.setItem(STORAGE_KEYS.LOCAL_INITIALIZED, '1');
        } catch {
          // ignore
        }
        hasHydratedServer.current = true;
        return;
      }

      // First launch on a brand-new device: hydrate from server once if available
      try {
        const res = await apiFetch('/api/ledger');
        if (!res.ok) {
          hasHydratedServer.current = true;
          return;
        }
        const data = (await res.json()) as {
          exists?: boolean;
          ledger?: {
            trades?: TradeRecord[];
            marketPrices?: Record<string, number>;
            quoteMeta?: Record<string, QuoteMeta>;
            settings?: Partial<AppSettings>;
          } | null;
        };
        if (cancelled) return;

        if (data.exists && data.ledger && Array.isArray(data.ledger.trades)) {
          setTrades(data.ledger.trades);
          if (data.ledger.marketPrices) setMarketPrices(data.ledger.marketPrices);
          if (data.ledger.quoteMeta) setQuoteMeta(data.ledger.quoteMeta);
          if (data.ledger.settings) {
            setSettings({ ...DEFAULT_SETTINGS, ...data.ledger.settings });
          }
        } else {
          await apiFetch('/api/ledger', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              trades,
              marketPrices,
              quoteMeta,
              settings,
            }),
          });
        }
        try {
          localStorage.setItem(STORAGE_KEYS.LOCAL_INITIALIZED, '1');
        } catch {
          // ignore
        }
        hasHydratedServer.current = true;
      } catch {
        hasHydratedServer.current = true;
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save to permanent localStorage (authoritative on device) + optional server mirror
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.LOCAL_INITIALIZED, '1');
      localStorage.setItem(STORAGE_KEYS.TRADES, JSON.stringify(trades));
      localStorage.setItem(STORAGE_KEYS.PRICES, JSON.stringify(marketPrices));
      localStorage.setItem(STORAGE_KEYS.QUOTE_META, JSON.stringify(quoteMeta));
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(settings));
    } catch {
      // ignore quota errors
    }

    if (!hasHydratedServer.current || !isAuthenticated) return;

    const timer = setTimeout(() => {
      void apiFetch('/api/ledger', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trades,
          marketPrices,
          quoteMeta,
          settings,
        }),
      }).catch(() => {
        // Offline / stateless host fallback: localStorage already persisted
      });
    }, 150);

    return () => clearTimeout(timer);
  }, [trades, marketPrices, quoteMeta, settings, isAuthenticated]);

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [settings.theme]);

  const portfolio = useMemo(
    () => computePortfolio(trades, marketPrices, settings),
    [trades, marketPrices, settings]
  );

  // Persist alert configuration, rules, and triggered notification history locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ALERT_CONFIG, JSON.stringify(alertConfig));
      localStorage.setItem(STORAGE_KEYS.ALERT_RULES, JSON.stringify(alertRules));
      localStorage.setItem(
        STORAGE_KEYS.TRIGGERED_ALERTS,
        JSON.stringify(triggeredAlerts.slice(0, 40))
      );
    } catch {
      // ignore quota errors
    }
  }, [alertConfig, alertRules, triggeredAlerts]);

  const appendTriggeredAlerts = useCallback(
    (incoming: TriggeredAlert[]) => {
      if (incoming.length === 0) return;
      const uniqueNew: TriggeredAlert[] = [];
      for (const item of incoming) {
        if (!knownAlertIdsRef.current.has(item.id)) {
          knownAlertIdsRef.current.add(item.id);
          uniqueNew.push(item);
        }
      }
      if (uniqueNew.length === 0) return;

      setTriggeredAlerts((prev) => [...uniqueNew, ...prev].slice(0, 40));
      setBannerDismissed(false);

      if (alertConfig.pushEnabled) {
        for (const item of uniqueNew.slice(0, 3)) {
          void dispatchSystemNotification(item.title, item.message, item.id);
        }
      }
    },
    [alertConfig.pushEnabled]
  );

  // Evaluate custom price target rules immediately whenever live or manual prices update
  useEffect(() => {
    if (alertRules.length === 0 || portfolio.holdings.length === 0) return;
    const priceAlerts = evaluatePriceRules(
      alertRules,
      portfolio.holdings,
      marketPrices
    );
    appendTriggeredAlerts(priceAlerts);
  }, [alertRules, portfolio.holdings, marketPrices, appendTriggeredAlerts]);

  const scanHoldingsForSignals = useCallback(async () => {
    if (portfolio.holdings.length === 0) {
      setScanSummaries([]);
      return;
    }

    setIsScanningAlerts(true);
    try {
      const results = await Promise.all(
        portfolio.holdings.map(async (holding) => {
          try {
            const res = await apiFetch(
              `/api/chart/kd?symbol=${encodeURIComponent(
                holding.symbol
              )}&market=${holding.market}&interval=${alertConfig.scanInterval}`
            );
            if (!res.ok) return null;
            const data = (await res.json()) as { bars?: KDBar[] };
            if (!data.bars || data.bars.length === 0) return null;
            return evaluateHoldingSignals(
              holding,
              data.bars,
              alertConfig.scanInterval,
              alertConfig.scanMode,
              alertConfig.notifyDragonTigerProximity
            );
          } catch {
            return null;
          }
        })
      );

      const summaries: HoldingScanSummary[] = [];
      const kdAlerts: TriggeredAlert[] = [];
      for (const r of results) {
        if (!r) continue;
        summaries.push(r.summary);
        kdAlerts.push(...r.alerts);
      }

      const priceAlerts = evaluatePriceRules(
        alertRules,
        portfolio.holdings,
        marketPrices
      );

      setScanSummaries(summaries);
      setLastScannedAt(
        new Date().toLocaleTimeString('zh-TW', { hour12: false })
      );
      appendTriggeredAlerts([...priceAlerts, ...kdAlerts]);
    } finally {
      setIsScanningAlerts(false);
    }
  }, [
    portfolio.holdings,
    alertConfig.scanInterval,
    alertConfig.scanMode,
    alertConfig.notifyDragonTigerProximity,
    alertRules,
    marketPrices,
    appendTriggeredAlerts,
  ]);

  const syncLiveQuotes = useCallback(
    async (explicitHoldings?: { market: Market; symbol: string }[]) => {
      const targetList = explicitHoldings ?? portfolio.holdings;
      if (targetList.length === 0) return;

      const items = Array.from(
        new Set(targetList.map((h) => `${h.market}:${h.symbol}`))
      );

      setIsSyncingQuotes(true);
      try {
        const res = await apiFetch(
          `/api/quotes?items=${encodeURIComponent(items.join(','))}`
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          quotes?: Record<string, QuoteMeta>;
          fetchedAt?: string;
        };
        const quotes = json.quotes ?? {};
        if (Object.keys(quotes).length > 0) {
          setMarketPrices((prev) => {
            const next = { ...prev };
            for (const [k, q] of Object.entries(quotes)) {
              if (q.price > 0) next[k] = q.price;
            }
            return next;
          });
          setQuoteMeta((prev) => {
            const next = { ...prev };
            for (const [k, q] of Object.entries(quotes)) {
              next[k] = { ...q, manual: false };
            }
            return next;
          });
          setLastSyncedAt(
            new Date().toLocaleTimeString('zh-TW', { hour12: false })
          );
        }
        if (alertConfig.autoScanSignals) {
          void scanHoldingsForSignals();
        }
      } catch {
        // Offline or network failure: keep existing cached prices
      } finally {
        setIsSyncingQuotes(false);
      }
    },
    [portfolio.holdings, alertConfig.autoScanSignals, scanHoldingsForSignals]
  );

  // Auto-sync live quotes once on initial load if enabled and authenticated
  useEffect(() => {
    if (!authChecked || !isAuthenticated || didInitialSync.current) return;
    if (settings.autoSyncQuotes && portfolio.holdings.length > 0) {
      didInitialSync.current = true;
      void syncLiveQuotes();
    }
  }, [
    authChecked,
    isAuthenticated,
    settings.autoSyncQuotes,
    portfolio.holdings.length,
    syncLiveQuotes,
  ]);

  // Ensure initial signal scan also runs if autoSyncQuotes is disabled but autoScanSignals is enabled
  useEffect(() => {
    if (!authChecked || !isAuthenticated || didInitialAlertScan.current) return;
    if (
      !settings.autoSyncQuotes &&
      alertConfig.autoScanSignals &&
      portfolio.holdings.length > 0
    ) {
      didInitialAlertScan.current = true;
      void scanHoldingsForSignals();
    }
  }, [
    authChecked,
    isAuthenticated,
    settings.autoSyncQuotes,
    alertConfig.autoScanSignals,
    portfolio.holdings.length,
    scanHoldingsForSignals,
  ]);

  const handleSaveTrade = (
    record: Omit<TradeRecord, 'id' | 'createdAt'>,
    existingId?: string
  ) => {
    const key = `${record.market}:${record.symbol}`;
    if (record.type !== 'DIVIDEND') {
      setMarketPrices((prev) => ({
        ...prev,
        [key]: prev[key] ?? record.price,
      }));
    }

    if (existingId) {
      setTrades((prev) =>
        prev.map((t) => (t.id === existingId ? { ...t, ...record } : t))
      );
    } else {
      const newTrade: TradeRecord = {
        ...record,
        id: `tr-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: Date.now(),
      };
      setTrades((prev) => [...prev, newTrade]);
      if (settings.autoSyncQuotes) {
        void syncLiveQuotes([{ market: record.market, symbol: record.symbol }]);
      }
    }
  };

  const handleDeleteTrade = (id: string) => {
    setTrades((prev) => prev.filter((t) => t.id !== id));
  };

  const handleUpdatePrice = (key: string, newPrice: number) => {
    setMarketPrices((prev) => ({ ...prev, [key]: newPrice }));
    setQuoteMeta((prev) => ({
      ...prev,
      [key]: {
        ...(prev[key] ?? { price: newPrice, source: '手動試算' }),
        price: newPrice,
        source: '手動試算',
        manual: true,
      },
    }));
  };

  const handleOpenNewTrade = (prefill?: {
    symbol?: string;
    name?: string;
    market?: Market;
    type?: TradeType;
  }) => {
    setEditingTrade(null);
    setTradePrefill(prefill ?? null);
    setIsTradeModalOpen(true);
  };

  const handleEditTrade = (trade: TradeRecord) => {
    setTradePrefill(null);
    setEditingTrade(trade);
    setIsTradeModalOpen(true);
  };

  const handleImportTrades = (imported: TradeRecord[]) => {
    setTrades((prev) => [...prev, ...imported]);
  };

  const handleRestoreDemo = () => {
    setTrades(BASELINE_00947_TRADES);
    setMarketPrices(BASELINE_00947_PRICES);
    setQuoteMeta({});
    void syncLiveQuotes(
      BASELINE_00947_TRADES.map((t) => ({ market: t.market, symbol: t.symbol }))
    );
  };

  const handleClearAll = () => {
    setTrades([]);
    setMarketPrices({});
    setQuoteMeta({});
    setLastSyncedAt(null);
  };

  const handleExportBackup = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      trades,
      marketPrices,
      quoteMeta,
      settings,
      alertConfig,
      alertRules,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stockledger-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRestoreBackup = (
    jsonText: string
  ): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(jsonText) as {
        trades?: TradeRecord[];
        marketPrices?: Record<string, number>;
        quoteMeta?: Record<string, QuoteMeta>;
        settings?: Partial<AppSettings>;
        alertConfig?: Partial<AlertChannelConfig>;
        alertRules?: PriceAlertRule[];
      };
      if (!parsed || !Array.isArray(parsed.trades)) {
        return { ok: false, message: '備份檔格式不正確，找不到交易紀錄。' };
      }
      setTrades(parsed.trades);
      if (parsed.marketPrices) setMarketPrices(parsed.marketPrices);
      if (parsed.quoteMeta) setQuoteMeta(parsed.quoteMeta);
      if (parsed.settings) {
        setSettings({ ...DEFAULT_SETTINGS, ...parsed.settings });
      }
      if (parsed.alertConfig) {
        setAlertConfig({ ...DEFAULT_ALERT_CONFIG, ...parsed.alertConfig });
      }
      if (Array.isArray(parsed.alertRules)) {
        setAlertRules(parsed.alertRules);
      }
      try {
        localStorage.setItem(STORAGE_KEYS.LOCAL_INITIALIZED, '1');
      } catch {
        // ignore
      }
      return {
        ok: true,
        message: `已成功還原 ${parsed.trades.length} 筆交易紀錄與相關設定。`,
      };
    } catch {
      return { ok: false, message: '無法解析備份檔案，請確認為有效 JSON 檔。' };
    }
  };

  const handleVerifyPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasscodeError(null);
    const code = passcodeInput.trim();
    if (!code) {
      setPasscodeError('請輸入存取密碼');
      return;
    }
    setIsVerifyingPasscode(true);
    try {
      const res = await fetch('/api/auth/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: code }),
      });
      if (!res.ok) {
        setPasscodeError('存取密碼不正確，請重試');
        return;
      }
      setStoredPasscode(code);
      setIsAuthenticated(true);
      setPasscodeInput('');
      if (settings.autoSyncQuotes && portfolio.holdings.length > 0) {
        void syncLiveQuotes();
      }
    } catch {
      setPasscodeError('連線失敗，無法驗證密碼');
    } finally {
      setIsVerifyingPasscode(false);
    }
  };

  const handleJumpToKdChart = (symbol: string) => {
    setSelectedSymbol(symbol);
    setActiveTab('charts');
    setTimeout(() => {
      document
        .getElementById('kd-chart-section')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const unreadAlerts = useMemo(
    () => triggeredAlerts.filter((a) => !a.read),
    [triggeredAlerts]
  );
  const latestUnreadAlert = unreadAlerts[0] ?? null;

  const { summary } = portfolio;
  const netPnlStyle = getPnlStyle(summary.totalNetPnlTwd, settings.colorConvention);
  const unrealizedStyle = getPnlStyle(
    summary.totalUnrealizedPnlTwd,
    settings.colorConvention
  );
  const realizedTotal = summary.totalRealizedPnlTwd + summary.totalDividendIncomeTwd;
  const realizedStyle = getPnlStyle(realizedTotal, settings.colorConvention);

  if (authRequired && !isAuthenticated) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 p-4">
        <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5 text-slate-900 dark:text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-slate-900 dark:text-white">
                StockLedger 股海帳本
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                此個人雲端實例已啟用存取密碼保護
              </p>
            </div>
          </div>

          <form onSubmit={handleVerifyPasscode} className="space-y-3">
            <div>
              <label
                htmlFor="access-passcode-input"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5"
              >
                存取密碼
              </label>
              <input
                id="access-passcode-input"
                type="password"
                autoFocus
                placeholder="請輸入設定的 ACCESS_PASSCODE"
                value={passcodeInput}
                onChange={(e) => setPasscodeInput(e.target.value)}
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
              />
            </div>
            {passcodeError && (
              <p className="text-xs text-rose-600 dark:text-rose-400">
                {passcodeError}
              </p>
            )}
            <button
              type="submit"
              disabled={isVerifyingPasscode}
              className="w-full min-h-[46px] rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 disabled:opacity-50 transition"
            >
              {isVerifyingPasscode ? '驗證中...' : '解鎖進入帳本'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col bg-[#F7F8FA] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      <OfflineIndicator />

      {/* Top Navigation Header — Strict 3-Zone Contract on Desktop, Compact App Bar on Mobile */}
      <header className="sticky top-0 z-30 pt-safe bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-13 md:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Title */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('overview');
            }}
            className="text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            StockLedger 股海帳本
          </a>

          {/* Zone 2: 4 Single-line Navigation Links (Desktop) */}
          <nav
            aria-label="主導覽列"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {(
              [
                { id: 'overview', label: '資產總覽' },
                { id: 'holdings', label: '持股部位' },
                { id: 'charts', label: '視覺報表' },
                { id: 'ledger', label: '交易紀錄' },
              ] as { id: ActiveTab; label: string }[]
            ).map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => setActiveTab(nav.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  activeTab === nav.id
                    ? 'border-slate-900 dark:border-white text-slate-900 dark:text-white font-semibold'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={() => handleOpenNewTrade()}
              className="min-h-[40px] md:min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 active:scale-[0.98] transition inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              記一筆交易
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Viewport */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 pt-5 pb-24 md:pb-12 space-y-6">
        {/* Workspace Utility Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              台股・ETF 損益帳本
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-num">
              個股 {(settings.twFeeDiscount * 10).toFixed(1)}折 / ETF{' '}
              {(settings.twEtfFeeDiscount * 10).toFixed(1)}折
            </span>
            {lastSyncedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">報價更新於 {lastSyncedAt}</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {portfolio.holdings.length > 0 && (
              <button
                type="button"
                onClick={() => syncLiveQuotes()}
                disabled={isSyncingQuotes}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 inline-flex items-center gap-1.5 transition whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isSyncingQuotes ? 'animate-spin' : ''}`}
                />
                {isSyncingQuotes ? '更新報價中...' : '更新最新股價'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setIsAlertsOpen(true)}
              className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition whitespace-nowrap ${
                unreadAlerts.length > 0
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              <span>
                買賣提醒
                {unreadAlerts.length > 0 ? ` (${unreadAlerts.length})` : ''}
              </span>
            </button>
            <PWAInstallButton variant="compact" />
            <button
              type="button"
              onClick={() =>
                setSettings((prev) => ({
                  ...prev,
                  theme: prev.theme === 'light' ? 'dark' : 'light',
                }))
              }
              aria-label="切換深淺色主題"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
            >
              {settings.theme === 'light' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition whitespace-nowrap"
            >
              <Settings className="w-3.5 h-3.5" />
              費率設定
            </button>
          </div>
        </div>

        {/* Non-blocking In-App Buy/Sell Signal Alert Banner */}
        {trades.length > 0 && latestUnreadAlert && !bannerDismissed && (
          <section
            aria-label="最新買賣點提醒"
            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3 min-w-0">
              <div className="mt-0.5 shrink-0">
                {latestUnreadAlert.action === 'STOP' ? (
                  <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                ) : latestUnreadAlert.action === 'BUY' ? (
                  <ArrowUpRight
                    className={`w-4 h-4 ${
                      settings.colorConvention === 'TW'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  />
                ) : latestUnreadAlert.action === 'SELL' ? (
                  <ArrowDownRight
                    className={`w-4 h-4 ${
                      settings.colorConvention === 'TW'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  />
                ) : (
                  <Bell className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                )}
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                  {latestUnreadAlert.title}
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                  {latestUnreadAlert.message}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setTriggeredAlerts((prev) =>
                    prev.map((a) =>
                      a.id === latestUnreadAlert.id ? { ...a, read: true } : a
                    )
                  );
                  handleJumpToKdChart(latestUnreadAlert.symbol);
                }}
                className="min-h-[36px] px-3 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 transition whitespace-nowrap"
              >
                看 KD 圖表
              </button>
              <button
                type="button"
                onClick={() => setIsAlertsOpen(true)}
                className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition whitespace-nowrap"
              >
                查看全部 ({unreadAlerts.length})
              </button>
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                aria-label="暫時收合提醒橫幅"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </section>
        )}

        {/* Empty Onboarding State */}
        {trades.length === 0 ? (
          <section className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 sm:p-12 text-center max-w-2xl mx-auto">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mb-2 text-balance">
              開始記錄您的第一筆台股或 ETF 交易
            </h1>
            <p className="text-sm sm:text-base text-slate-500 dark:text-slate-400 leading-relaxed mb-6">
              輸入代號即可自動搜尋股票名稱、判斷個股與 ETF 交易費率，並抓取最新市價計算即時損益與收益率。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => handleOpenNewTrade()}
                className="min-h-[48px] px-6 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 transition inline-flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                新增第一筆交易
              </button>
              <button
                type="button"
                onClick={handleRestoreDemo}
                className="min-h-[48px] px-5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition"
              >
                重設為 00947 初始持股
              </button>
            </div>
          </section>
        ) : (
          <>
            {(activeTab === 'overview' || activeTab === 'charts') && (
              <section
                aria-label="投資組合核心指標"
                className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
              >
                {/* KPI 1: Total Portfolio Value */}
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    目前持股總市值
                  </div>
                  <div className="text-2xl font-bold font-mono-num text-slate-900 dark:text-white tracking-tight">
                    {formatCurrency(summary.totalMarketValueTwd, 'TWD')}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-mono-num">
                    持股成本 {formatCurrency(summary.totalCostBasisTwd, 'TWD')} ·{' '}
                    {summary.holdingsCount} 檔標的
                  </div>
                </div>

                {/* KPI 2: Total Net P&L & Yield */}
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    總累積損益與收益率
                  </div>
                  <div
                    className={`text-2xl font-bold font-mono-num tracking-tight ${netPnlStyle.text}`}
                  >
                    {formatCurrency(summary.totalNetPnlTwd, 'TWD', { signed: true })}
                  </div>
                  <div
                    className={`inline-flex items-center gap-1 text-xs font-semibold font-mono-num mt-2 ${netPnlStyle.text}`}
                  >
                    {summary.totalNetPnlTwd >= 0 ? (
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    ) : (
                      <ArrowDownRight className="w-3.5 h-3.5" />
                    )}
                    <span>總報酬率 {formatPercent(summary.totalReturnPct)}</span>
                  </div>
                </div>

                {/* KPI 3: Unrealized P&L */}
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    帳面未實現損益
                  </div>
                  <div
                    className={`text-2xl font-bold font-mono-num tracking-tight ${unrealizedStyle.text}`}
                  >
                    {formatCurrency(summary.totalUnrealizedPnlTwd, 'TWD', {
                      signed: true,
                    })}
                  </div>
                  <div
                    className={`inline-flex items-center gap-1 text-xs font-semibold font-mono-num mt-2 ${unrealizedStyle.text}`}
                  >
                    {summary.totalUnrealizedPnlTwd >= 0 ? (
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    ) : (
                      <ArrowDownRight className="w-3.5 h-3.5" />
                    )}
                    <span>
                      未實現率 {formatPercent(summary.totalUnrealizedReturnPct)}
                    </span>
                  </div>
                </div>

                {/* KPI 4: Realized + Dividends */}
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
                  <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                    已實現損益與股息
                  </div>
                  <div
                    className={`text-2xl font-bold font-mono-num tracking-tight ${realizedStyle.text}`}
                  >
                    {formatCurrency(realizedTotal, 'TWD', { signed: true })}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mt-2 font-mono-num">
                    股息 {formatCurrency(summary.totalDividendIncomeTwd, 'TWD')}
                    {summary.closedTradesCount > 0 &&
                      ` · 賣出勝率 ${summary.winRatePct.toFixed(0)}%`}
                  </div>
                </div>
              </section>
            )}

            {activeTab === 'overview' && (
              <div className="space-y-6">
                <PortfolioCharts
                  timeline={portfolio.timeline}
                  holdings={portfolio.holdings}
                  colorConvention={settings.colorConvention}
                  totalMarketValueTwd={summary.totalMarketValueTwd}
                  selectedSymbol={selectedSymbol}
                  onSelectSymbol={setSelectedSymbol}
                />
                <HoldingsList
                  holdings={portfolio.holdings}
                  closedPositions={portfolio.closedPositions}
                  quoteMeta={quoteMeta}
                  isSyncingQuotes={isSyncingQuotes}
                  lastSyncedAt={lastSyncedAt}
                  colorConvention={settings.colorConvention}
                  selectedSymbol={selectedSymbol}
                  onSyncQuotes={() => syncLiveQuotes()}
                  onUpdatePrice={handleUpdatePrice}
                  onOpenCostAnalysis={(target) => setCostAnalysisTarget(target)}
                  onQuickTrade={(prefill) => handleOpenNewTrade(prefill)}
                />
              </div>
            )}

            {activeTab === 'holdings' && (
              <HoldingsList
                holdings={portfolio.holdings}
                closedPositions={portfolio.closedPositions}
                quoteMeta={quoteMeta}
                isSyncingQuotes={isSyncingQuotes}
                lastSyncedAt={lastSyncedAt}
                colorConvention={settings.colorConvention}
                selectedSymbol={selectedSymbol}
                onSyncQuotes={() => syncLiveQuotes()}
                onUpdatePrice={handleUpdatePrice}
                onOpenCostAnalysis={(target) => setCostAnalysisTarget(target)}
                onQuickTrade={(prefill) => handleOpenNewTrade(prefill)}
              />
            )}

            {activeTab === 'charts' && (
              <PortfolioCharts
                timeline={portfolio.timeline}
                holdings={portfolio.holdings}
                colorConvention={settings.colorConvention}
                totalMarketValueTwd={summary.totalMarketValueTwd}
                selectedSymbol={selectedSymbol}
                onSelectSymbol={setSelectedSymbol}
              />
            )}

            {activeTab === 'ledger' && (
              <TradeLedger
                trades={portfolio.enrichedTrades}
                rawTrades={trades}
                colorConvention={settings.colorConvention}
                onEdit={handleEditTrade}
                onDelete={handleDeleteTrade}
                onImportTrades={handleImportTrades}
              />
            )}
          </>
        )}
      </main>

      {/* Fixed Bottom Tab Bar for iOS / Mobile Ergonomic Thumb Zone */}
      <nav
        aria-label="行動版底部導覽"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe"
      >
        <div className="grid grid-cols-5 items-center h-16">
          {(
            [
              { id: 'overview', label: '總覽', icon: LayoutGrid },
              { id: 'holdings', label: '持股', icon: Briefcase },
              { id: 'charts', label: '報表', icon: BarChart2 },
              { id: 'ledger', label: '紀錄', icon: ListOrdered },
            ] as { id: ActiveTab; label: string; icon: typeof LayoutGrid }[]
          ).map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-full flex flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                <Icon className="w-5 h-5" strokeWidth={active ? 2.25 : 1.75} />
                <span className="text-[11px] font-medium tracking-tight">
                  {item.label}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setIsSettingsOpen(true)}
            className="h-full flex flex-col items-center justify-center gap-1 text-slate-400 dark:text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <Settings className="w-5 h-5" strokeWidth={1.75} />
            <span className="text-[11px] font-medium tracking-tight">設定</span>
          </button>
        </div>
      </nav>

      {/* Modals */}
      <TradeModal
        isOpen={isTradeModalOpen}
        onClose={() => setIsTradeModalOpen(false)}
        onSave={handleSaveTrade}
        editingTrade={editingTrade}
        prefill={tradePrefill}
        holdings={portfolio.holdings}
        settings={settings}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={setSettings}
        onRestoreDemo={handleRestoreDemo}
        onClearAll={handleClearAll}
        onExportBackup={handleExportBackup}
        onRestoreBackup={handleRestoreBackup}
      />

      <CostAnalysisModal
        isOpen={costAnalysisTarget !== null}
        onClose={() => setCostAnalysisTarget(null)}
        initialTarget={costAnalysisTarget}
        holdings={portfolio.holdings}
        closedPositions={portfolio.closedPositions}
        trades={trades}
        marketPrices={marketPrices}
        settings={settings}
      />

      <SignalAlertsModal
        isOpen={isAlertsOpen}
        onClose={() => setIsAlertsOpen(false)}
        holdings={portfolio.holdings}
        marketPrices={marketPrices}
        colorConvention={settings.colorConvention}
        config={alertConfig}
        onUpdateConfig={setAlertConfig}
        rules={alertRules}
        onAddRule={(rule) =>
          setAlertRules((prev) => [
            {
              ...rule,
              id: `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              createdAt: Date.now(),
            },
            ...prev,
          ])
        }
        onToggleRule={(id) =>
          setAlertRules((prev) =>
            prev.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
          )
        }
        onDeleteRule={(id) =>
          setAlertRules((prev) => prev.filter((r) => r.id !== id))
        }
        alerts={triggeredAlerts}
        scanSummaries={scanSummaries}
        isScanning={isScanningAlerts}
        lastScannedAt={lastScannedAt}
        onScanNow={() => void scanHoldingsForSignals()}
        onMarkAllRead={() =>
          setTriggeredAlerts((prev) => prev.map((a) => ({ ...a, read: true })))
        }
        onMarkRead={(id) =>
          setTriggeredAlerts((prev) =>
            prev.map((a) => (a.id === id ? { ...a, read: true } : a))
          )
        }
        onClearAlerts={() => {
          knownAlertIdsRef.current.clear();
          setTriggeredAlerts([]);
        }}
        onJumpToChart={handleJumpToKdChart}
        onQuickTrade={(prefill) => handleOpenNewTrade(prefill)}
      />
    </div>
  );
}
