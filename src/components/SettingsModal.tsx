import React, { useRef, useState } from 'react';
import { Download, Moon, RotateCcw, Sun, Trash2, Upload, X } from 'lucide-react';
import type { AppSettings } from '../types/stock';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSettings: (next: AppSettings) => void;
  onRestoreDemo: () => void;
  onClearAll: () => void;
  onExportBackup: () => void;
  onRestoreBackup: (jsonText: string) => { ok: boolean; message: string };
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onUpdateSettings,
  onRestoreDemo,
  onClearAll,
  onExportBackup,
  onRestoreBackup,
}) => {
  const [confirmClear, setConfirmClear] = useState(false);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/50 backdrop-blur-xs p-0 md:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        className="w-full md:max-w-md max-h-[90dvh] flex flex-col rounded-t-3xl md:rounded-2xl bg-white dark:bg-slate-900 border-t md:border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pt-3 pb-1 md:hidden shrink-0">
          <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
          <h2
            id="settings-modal-title"
            className="text-lg font-semibold text-slate-900 dark:text-white"
          >
            帳本與手續費設定
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉設定"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto px-6 py-5 space-y-6 pb-safe">
          {/* Appearance Theme */}
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              外觀顯示模式
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, theme: 'light' })}
                className={`min-h-[42px] rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition ${
                  settings.theme === 'light'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Sun className="w-4 h-4" />
                淺色模式
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, theme: 'dark' })}
                className={`min-h-[42px] rounded-lg text-sm font-medium inline-flex items-center justify-center gap-2 transition ${
                  settings.theme === 'dark'
                    ? 'bg-slate-700 text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Moon className="w-4 h-4" />
                深色模式
              </button>
            </div>
          </div>

          {/* Color Convention */}
          <div>
            <label className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
              漲跌色彩習慣
            </label>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, colorConvention: 'TW' })
                }
                className={`min-h-[42px] rounded-lg text-sm font-medium transition ${
                  settings.colorConvention === 'TW'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                台股（紅漲綠跌）
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateSettings({ ...settings, colorConvention: 'US' })
                }
                className={`min-h-[42px] rounded-lg text-sm font-medium transition ${
                  settings.colorConvention === 'US'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                國際（綠漲紅跌）
              </button>
            </div>
          </div>

          {/* Stock vs ETF Fee Discounts */}
          <div className="space-y-3">
            <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
              台股券商手續費率設定（牌告 0.1425%）
            </span>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="tw-stock-discount"
                  className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                >
                  一般個股折數
                </label>
                <select
                  id="tw-stock-discount"
                  value={settings.twFeeDiscount}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      twFeeDiscount: parseFloat(e.target.value),
                    })
                  }
                  className="w-full min-h-[46px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
                >
                  <option value={0.18}>1.8 折 (0.0257%)</option>
                  <option value={0.2}>2.0 折 (0.0285%)</option>
                  <option value={0.28}>2.8 折 (0.0399%)</option>
                  <option value={0.35}>3.5 折 (0.0499%)</option>
                  <option value={0.5}>5.0 折 (0.0713%)</option>
                  <option value={0.6}>6.0 折 (0.0855%)</option>
                  <option value={1}>無折扣 (0.1425%)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="tw-stock-minfee"
                  className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                >
                  一般個股最低手續費
                </label>
                <select
                  id="tw-stock-minfee"
                  value={settings.twMinFee}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      twMinFee: parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full min-h-[46px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
                >
                  <option value={1}>NT$1（零股優惠）</option>
                  <option value={20}>NT$20（標準低消）</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="tw-etf-discount"
                  className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                >
                  ETF 手續費折數
                </label>
                <select
                  id="tw-etf-discount"
                  value={settings.twEtfFeeDiscount}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      twEtfFeeDiscount: parseFloat(e.target.value),
                    })
                  }
                  className="w-full min-h-[46px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
                >
                  <option value={0}>0 元（免手續費方案）</option>
                  <option value={0.1}>1.0 折 (0.0143%)</option>
                  <option value={0.18}>1.8 折 (0.0257%)</option>
                  <option value={0.2}>2.0 折 (0.0285%)</option>
                  <option value={0.28}>2.8 折 (0.0399%)</option>
                  <option value={0.5}>5.0 折 (0.0713%)</option>
                  <option value={0.6}>6.0 折 (0.0855%)</option>
                  <option value={1}>無折扣 (0.1425%)</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="tw-etf-minfee"
                  className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                >
                  ETF 最低手續費
                </label>
                <select
                  id="tw-etf-minfee"
                  value={settings.twEtfMinFee}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      twEtfMinFee: parseInt(e.target.value, 10),
                    })
                  }
                  className="w-full min-h-[46px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base sm:text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
                >
                  <option value={1}>NT$1（券商定期定額 / ETF 優惠）</option>
                  <option value={20}>NT$20（標準低消）</option>
                </select>
              </div>
            </div>
          </div>

          {/* Auto Sync Live Quotes & USD Rate */}
          <div className="grid grid-cols-2 gap-3 items-end">
            <div>
              <label
                htmlFor="usd-twd-input"
                className="block text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5"
              >
                美元換算匯率 (選用)
              </label>
              <input
                id="usd-twd-input"
                type="number"
                inputMode="decimal"
                step="0.1"
                min="1"
                value={settings.usdToTwd}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!isNaN(val) && val > 0) {
                    onUpdateSettings({ ...settings, usdToTwd: val });
                  }
                }}
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-base font-mono-num text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-white"
              />
            </div>

            <button
              type="button"
              onClick={() =>
                onUpdateSettings({
                  ...settings,
                  autoSyncQuotes: !settings.autoSyncQuotes,
                })
              }
              className={`min-h-[46px] px-3.5 rounded-xl border text-xs font-medium text-left transition ${
                settings.autoSyncQuotes
                  ? 'border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              開啟時自動抓取股價：
              <span className="font-bold ml-1">
                {settings.autoSyncQuotes ? '開啟' : '關閉'}
              </span>
            </button>
          </div>

          {/* iOS / PWA Installation */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-4 border border-slate-200/70 dark:border-slate-700/70 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                iOS 主畫面安裝與離線使用
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                所有交易紀錄均安全儲存於您的裝置本機，支援加到 iPhone / iPad 主畫面離線查閱。
              </p>
            </div>
            <PWAInstallButton variant="card" />
          </div>

          {/* Data Management */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div>
              <span className="block text-xs font-medium text-slate-500 dark:text-slate-400">
                單機資料管理與完整備份
              </span>
              <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5">
                本機裝置儲存優先：交易、設定與到價提醒安全保存在此裝置，不受無磁碟雲端主機重啟影響。建議定期匯出備份檔。
              </p>
            </div>
            <input
              ref={backupInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                const reader = new FileReader();
                reader.onload = () => {
                  if (typeof reader.result === 'string') {
                    const res = onRestoreBackup(reader.result);
                    setBackupStatus(res.message);
                  }
                };
                reader.readAsText(file);
                e.target.value = '';
              }}
            />
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onExportBackup}
                className="min-h-[44px] px-4 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 inline-flex items-center gap-2 transition"
              >
                <Download className="w-4 h-4" />
                匯出完整備份 (.json)
              </button>

              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2 transition"
              >
                <Upload className="w-4 h-4" />
                從備份還原
              </button>

              <button
                type="button"
                onClick={() => {
                  onRestoreDemo();
                  onClose();
                }}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-2 transition"
              >
                <RotateCcw className="w-4 h-4" />
                重設為 00947 初始持股
              </button>

              {!confirmClear ? (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="min-h-[44px] px-4 rounded-xl border border-rose-200 dark:border-rose-900 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 inline-flex items-center gap-2 transition"
                >
                  <Trash2 className="w-4 h-4" />
                  清空全部紀錄
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setConfirmClear(false);
                    onClose();
                  }}
                  className="min-h-[44px] px-4 rounded-xl bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 transition"
                >
                  確定全部清空？
                </button>
              )}
            </div>
            {backupStatus && (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {backupStatus}
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
