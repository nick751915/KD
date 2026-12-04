import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type TwExchange = 'tse' | 'otc';
type TwSecurityType = 'STOCK' | 'ETF' | 'BOND_ETF';

interface DirectoryEntry {
  code: string;
  name: string;
  exchange: TwExchange;
  securityType: TwSecurityType;
  price: number | null;
  change: number | null;
}

interface QuoteResult {
  key: string;
  symbol: string;
  market: 'TW' | 'US';
  name?: string;
  price: number;
  previousClose?: number;
  change?: number;
  changePct?: number;
  exchange?: TwExchange;
  securityType?: TwSecurityType;
  source: string;
  time?: string;
}

function classifyTwSecurity(code: string, name: string): TwSecurityType {
  const upper = code.trim().toUpperCase();
  if (upper.startsWith('00')) {
    if (
      upper.endsWith('B') ||
      /美債|公債|公司債|投等債|金融債|非投等債|國債|債券/.test(name)
    ) {
      return 'BOND_ETF';
    }
    return 'ETF';
  }
  return 'STOCK';
}

const FALLBACK_DIRECTORY: DirectoryEntry[] = [
  { code: '00947', name: '台新臺灣IC設計', exchange: 'tse', securityType: 'ETF', price: null, change: null },
  { code: '2330', name: '台積電', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2317', name: '鴻海', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2454', name: '聯發科', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2308', name: '台達電', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2382', name: '廣達', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2881', name: '富邦金', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2882', name: '國泰金', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2891', name: '中信金', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2884', name: '玉山金', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2886', name: '兆豐金', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2303', name: '聯電', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '3711', name: '日月光投控', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '2412', name: '中華電', exchange: 'tse', securityType: 'STOCK', price: null, change: null },
  { code: '0050', name: '元大台灣50', exchange: 'tse', securityType: 'ETF', price: null, change: null },
  { code: '0056', name: '元大高股息', exchange: 'tse', securityType: 'ETF', price: null, change: null },
  { code: '00878', name: '國泰永續高股息', exchange: 'tse', securityType: 'ETF', price: null, change: null },
  { code: '00919', name: '群益台灣精選高息', exchange: 'tse', securityType: 'ETF', price: null, change: null },
  { code: '00929', name: '復華台灣科技優息', exchange: 'tse', securityType: 'ETF', price: null, change: null },
  { code: '006208', name: '富邦台50', exchange: 'tse', securityType: 'ETF', price: null, change: null },
  { code: '00713', name: '元大台灣高息低波', exchange: 'tse', securityType: 'ETF', price: null, change: null },
  { code: '00940', name: '元大台灣價值高息', exchange: 'tse', securityType: 'ETF', price: null, change: null },
  { code: '00679B', name: '元大美債20年', exchange: 'otc', securityType: 'BOND_ETF', price: null, change: null },
  { code: '00687B', name: '國泰20年美債', exchange: 'otc', securityType: 'BOND_ETF', price: null, change: null },
  { code: '00937B', name: '群益ESG投等債20+', exchange: 'otc', securityType: 'BOND_ETF', price: null, change: null },
  { code: '00720B', name: '元大投資級公司債', exchange: 'otc', securityType: 'BOND_ETF', price: null, change: null },
];

let directoryCache: DirectoryEntry[] = [...FALLBACK_DIRECTORY];
let directoryMap = new Map<string, DirectoryEntry>(
  FALLBACK_DIRECTORY.map((item) => [item.code, item])
);
let lastDirectoryFetch = 0;
let directoryFetchPromise: Promise<void> | null = null;
const DIRECTORY_TTL_MS = 30 * 60 * 1000;

async function fetchJsonWithTimeout(url: string, timeoutMs = 8000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148',
        Accept: 'application/json',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function ensureDirectoryLoaded(force = false): Promise<void> {
  const now = Date.now();
  if (!force && lastDirectoryFetch > 0 && now - lastDirectoryFetch < DIRECTORY_TTL_MS) {
    return;
  }
  if (directoryFetchPromise) {
    return directoryFetchPromise;
  }

  directoryFetchPromise = (async () => {
    try {
      const [twseRes, tpexRes] = await Promise.allSettled([
        fetchJsonWithTimeout('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL', 9000),
        fetchJsonWithTimeout('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes', 9000),
      ]);

      const merged = new Map<string, DirectoryEntry>();

      if (twseRes.status === 'fulfilled' && Array.isArray(twseRes.value)) {
        for (const row of twseRes.value as Array<Record<string, string>>) {
          const code = String(row.Code ?? '').trim().toUpperCase();
          const name = String(row.Name ?? '').trim();
          if (!code || !name) continue;
          const price = parseFloat(String(row.ClosingPrice ?? ''));
          const change = parseFloat(String(row.Change ?? ''));
          merged.set(code, {
            code,
            name,
            exchange: 'tse',
            securityType: classifyTwSecurity(code, name),
            price: Number.isFinite(price) && price > 0 ? price : null,
            change: Number.isFinite(change) ? change : null,
          });
        }
      }

      if (tpexRes.status === 'fulfilled' && Array.isArray(tpexRes.value)) {
        for (const row of tpexRes.value as Array<Record<string, string>>) {
          const code = String(row.SecuritiesCompanyCode ?? '').trim().toUpperCase();
          const name = String(row.CompanyName ?? '').trim();
          if (!code || !name || merged.has(code)) continue;
          const price = parseFloat(String(row.Close ?? ''));
          const change = parseFloat(String(row.Change ?? ''));
          merged.set(code, {
            code,
            name,
            exchange: 'otc',
            securityType: classifyTwSecurity(code, name),
            price: Number.isFinite(price) && price > 0 ? price : null,
            change: Number.isFinite(change) ? change : null,
          });
        }
      }

      if (merged.size > 50) {
        for (const fb of FALLBACK_DIRECTORY) {
          if (!merged.has(fb.code)) {
            merged.set(fb.code, fb);
          }
        }
        directoryMap = merged;
        directoryCache = Array.from(merged.values());
        lastDirectoryFetch = Date.now();
      }
    } catch {
      // Keep existing cache on error
    } finally {
      directoryFetchPromise = null;
    }
  })();

  return directoryFetchPromise;
}

function parseNumericField(raw: unknown): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw : undefined;
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '--') return undefined;
  const n = parseFloat(cleaned);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

async function fetchYahooQuote(
  yahooSymbol: string,
  market: 'TW' | 'US',
  origSymbol: string
): Promise<QuoteResult | null> {
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      yahooSymbol
    )}?interval=1d&range=1d`;
    const data = (await fetchJsonWithTimeout(url, 6000)) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            chartPreviousClose?: number;
            previousClose?: number;
            shortName?: string;
            longName?: string;
            regularMarketTime?: number;
          };
        }>;
      };
    };
    const meta = data?.chart?.result?.[0]?.meta;
    if (!meta || typeof meta.regularMarketPrice !== 'number' || meta.regularMarketPrice <= 0) {
      return null;
    }
    const price = meta.regularMarketPrice;
    const prev = meta.previousClose ?? meta.chartPreviousClose;
    const change = typeof prev === 'number' && prev > 0 ? price - prev : undefined;
    const changePct =
      typeof prev === 'number' && prev > 0 && change !== undefined
        ? (change / prev) * 100
        : undefined;
    const dirEntry = market === 'TW' ? directoryMap.get(origSymbol) : undefined;
    return {
      key: `${market}:${origSymbol}`,
      symbol: origSymbol,
      market,
      name: dirEntry?.name ?? meta.shortName ?? meta.longName,
      price,
      previousClose: prev,
      change,
      changePct,
      exchange: dirEntry?.exchange ?? (yahooSymbol.endsWith('.TWO') ? 'otc' : 'tse'),
      securityType:
        market === 'TW'
          ? dirEntry?.securityType ??
            classifyTwSecurity(origSymbol, dirEntry?.name ?? meta.shortName ?? '')
          : undefined,
      source: 'Yahoo Finance',
      time: meta.regularMarketTime
        ? new Date(meta.regularMarketTime * 1000).toLocaleTimeString('zh-TW', {
            hour12: false,
          })
        : undefined,
    };
  } catch {
    return null;
  }
}

async function fetchTwMisBatch(twSymbols: string[]): Promise<Map<string, QuoteResult>> {
  const results = new Map<string, QuoteResult>();
  if (twSymbols.length === 0) return results;

  const channels: string[] = [];
  for (const sym of twSymbols) {
    const entry = directoryMap.get(sym);
    if (entry) {
      channels.push(`${entry.exchange}_${sym}.tw`);
    } else {
      channels.push(`tse_${sym}.tw`, `otc_${sym}.tw`);
    }
  }

  try {
    const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(
      channels.join('|')
    )}&json=1&delay=0`;
    const data = (await fetchJsonWithTimeout(url, 6500)) as {
      msgArray?: Array<Record<string, string>>;
    };
    const arr = data?.msgArray ?? [];

    for (const item of arr) {
      const sym = String(item.c ?? '').trim().toUpperCase();
      if (!sym) continue;
      const name = String(item.n ?? '').trim();
      const ex: TwExchange = item.ex === 'otc' ? 'otc' : 'tse';
      const lastTrade = parseNumericField(item.z);
      const prevClose = parseNumericField(item.y);
      // Fallback to best bid/ask mid or previous close if z is "-" (before open / odd moment)
      const bestBid = parseNumericField(String(item.b ?? '').split('_')[0]);
      const bestAsk = parseNumericField(String(item.a ?? '').split('_')[0]);
      const price = lastTrade ?? bestBid ?? bestAsk ?? prevClose;

      if (!price) continue;

      const change = prevClose ? price - prevClose : undefined;
      const changePct = prevClose && change !== undefined ? (change / prevClose) * 100 : undefined;
      const dirEntry = directoryMap.get(sym);

      results.set(`TW:${sym}`, {
        key: `TW:${sym}`,
        symbol: sym,
        market: 'TW',
        name: dirEntry?.name ?? (name || sym),
        price,
        previousClose: prevClose,
        change,
        changePct,
        exchange: ex,
        securityType: dirEntry?.securityType ?? classifyTwSecurity(sym, name || sym),
        source: lastTrade ? '證交所即時行情' : '證交所參考價',
        time: item.t || undefined,
      });
    }
  } catch {
    // Fall back individually to Yahoo Finance / directory
  }

  return results;
}

const DATA_DIR = path.resolve(__dirname, 'data');
const LEDGER_FILE = path.join(DATA_DIR, 'ledger.json');

interface PersistedLedger {
  version: number;
  updatedAt: string;
  trades: unknown[];
  marketPrices: Record<string, number>;
  quoteMeta: Record<string, unknown>;
  settings: Record<string, unknown>;
}

function readLedgerFile(): PersistedLedger | null {
  try {
    if (!fs.existsSync(LEDGER_FILE)) return null;
    const raw = fs.readFileSync(LEDGER_FILE, 'utf-8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw) as PersistedLedger;
    if (!parsed || !Array.isArray(parsed.trades)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeLedgerFile(payload: PersistedLedger): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmpFile = `${LEDGER_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(payload, null, 2), 'utf-8');
  fs.renameSync(tmpFile, LEDGER_FILE);
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Warm up TWSE/TPEX directory asynchronously on startup
  void ensureDirectoryLoaded(true);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, directoryCount: directoryCache.length });
  });

  const accessPasscode = (process.env.ACCESS_PASSCODE ?? '').trim();
  const matchesPasscode = (candidate: string): boolean => {
    if (!accessPasscode) return true;
    const expectedHash = crypto.createHash('sha256').update(accessPasscode).digest();
    const candidateHash = crypto.createHash('sha256').update(candidate.trim()).digest();
    return crypto.timingSafeEqual(expectedHash, candidateHash);
  };

  app.get('/api/auth/status', (req, res) => {
    const provided = String(req.headers['x-access-passcode'] ?? '');
    res.json({
      required: Boolean(accessPasscode),
      authenticated: !accessPasscode || matchesPasscode(provided),
    });
  });

  app.post('/api/auth/verify', (req, res) => {
    if (!accessPasscode) {
      res.json({ ok: true });
      return;
    }
    const candidate = String((req.body as { passcode?: string } | undefined)?.passcode ?? '');
    if (matchesPasscode(candidate)) {
      res.json({ ok: true });
      return;
    }
    res.status(401).json({ error: '存取密碼錯誤' });
  });

  app.use('/api', (req, res, next) => {
    if (!accessPasscode) {
      next();
      return;
    }
    if (req.path === '/health' || req.path === '/auth/status' || req.path === '/auth/verify') {
      next();
      return;
    }
    const provided = String(req.headers['x-access-passcode'] ?? '');
    if (!matchesPasscode(provided)) {
      res.status(401).json({ error: '需要驗證存取密碼' });
      return;
    }
    next();
  });

  // Persistent Ledger Storage (survives code edits, rebuilds, and browser refreshes)
  app.get('/api/ledger', (_req, res) => {
    const ledger = readLedgerFile();
    if (!ledger) {
      res.json({ exists: false, ledger: null });
      return;
    }
    res.json({ exists: true, ledger });
  });

  app.put('/api/ledger', (req, res) => {
    const body = req.body as Partial<PersistedLedger> | undefined;
    if (!body || !Array.isArray(body.trades)) {
      res.status(400).json({ error: 'Invalid ledger payload: trades array required' });
      return;
    }
    const nextLedger: PersistedLedger = {
      version: 1,
      updatedAt: new Date().toISOString(),
      trades: body.trades,
      marketPrices:
        body.marketPrices && typeof body.marketPrices === 'object'
          ? body.marketPrices
          : {},
      quoteMeta:
        body.quoteMeta && typeof body.quoteMeta === 'object'
          ? body.quoteMeta
          : {},
      settings:
        body.settings && typeof body.settings === 'object'
          ? body.settings
          : {},
    };
    try {
      writeLedgerFile(nextLedger);
      res.json({ ok: true, updatedAt: nextLedger.updatedAt });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save ledger',
      });
    }
  });

  // 1. Search Taiwan stocks & ETFs by symbol or name
  app.get('/api/tw/search', async (req, res) => {
    await ensureDirectoryLoaded();
    const rawQ = String(req.query.q ?? '').trim();
    if (!rawQ) {
      const popularCodes = ['2330', '0050', '0056', '00878', '00919', '006208', '00679B', '2317', '2454', '2881'];
      const popular = popularCodes
        .map((c) => directoryMap.get(c))
        .filter((x): x is DirectoryEntry => Boolean(x));
      res.json({ results: popular });
      return;
    }

    const qUpper = rawQ.toUpperCase();
    const qLower = rawQ.toLowerCase();

    const exactMatches: DirectoryEntry[] = [];
    const prefixMatches: DirectoryEntry[] = [];
    const nameMatches: DirectoryEntry[] = [];

    for (const item of directoryCache) {
      if (item.code === qUpper) {
        exactMatches.push(item);
      } else if (item.code.startsWith(qUpper)) {
        prefixMatches.push(item);
      } else if (
        item.code.includes(qUpper) ||
        item.name.toLowerCase().includes(qLower)
      ) {
        nameMatches.push(item);
      }
    }

    const combined = [...exactMatches, ...prefixMatches, ...nameMatches].slice(0, 15);
    res.json({ results: combined });
  });

  // 2. Lookup single Taiwan symbol (auto-fill name, securityType, and live price)
  app.get('/api/tw/lookup', async (req, res) => {
    await ensureDirectoryLoaded();
    const symbol = String(req.query.symbol ?? '').trim().toUpperCase();
    if (!symbol) {
      res.status(400).json({ error: 'symbol is required' });
      return;
    }

    const dir = directoryMap.get(symbol);
    const misMap = await fetchTwMisBatch([symbol]);
    const misQuote = misMap.get(`TW:${symbol}`);
    if (misQuote) {
      res.json({ found: true, data: misQuote });
      return;
    }

    // Try Yahoo Finance .TW then .TWO
    const yahooTw =
      (await fetchYahooQuote(`${symbol}.TW`, 'TW', symbol)) ??
      (await fetchYahooQuote(`${symbol}.TWO`, 'TW', symbol));
    if (yahooTw) {
      res.json({ found: true, data: yahooTw });
      return;
    }

    if (dir) {
      res.json({
        found: true,
        data: {
          key: `TW:${dir.code}`,
          symbol: dir.code,
          market: 'TW',
          name: dir.name,
          price: dir.price ?? 0,
          change: dir.change ?? undefined,
          exchange: dir.exchange,
          securityType: dir.securityType,
          source: '上市櫃每日收盤',
        },
      });
      return;
    }

    res.json({ found: false });
  });

  // 3. Batch fetch latest quotes for portfolio holdings
  app.get('/api/quotes', async (req, res) => {
    await ensureDirectoryLoaded();
    const rawItems = String(req.query.items ?? '').trim();
    if (!rawItems) {
      res.json({ quotes: {}, fetchedAt: new Date().toISOString() });
      return;
    }

    const tokens = rawItems
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    const twSymbols: string[] = [];
    const usSymbols: string[] = [];

    for (const token of tokens) {
      if (token.includes(':')) {
        const [mkt, sym] = token.split(':');
        if (mkt === 'US') usSymbols.push(sym.toUpperCase());
        else twSymbols.push(sym.toUpperCase());
      } else {
        twSymbols.push(token.toUpperCase());
      }
    }

    const quotes: Record<string, QuoteResult> = {};

    // Fetch TW batch via MIS first
    const uniqueTw = Array.from(new Set(twSymbols));
    const misResults = await fetchTwMisBatch(uniqueTw);
    misResults.forEach((val, key) => {
      quotes[key] = val;
    });

    // Fallback for any missing TW symbols via Yahoo Finance or cached OpenAPI price
    const missingTw = uniqueTw.filter((sym) => !quotes[`TW:${sym}`]);
    await Promise.all(
      missingTw.map(async (sym) => {
        const dir = directoryMap.get(sym);
        const suffix = dir?.exchange === 'otc' ? '.TWO' : '.TW';
        const q =
          (await fetchYahooQuote(`${sym}${suffix}`, 'TW', sym)) ??
          (await fetchYahooQuote(
            `${sym}${suffix === '.TW' ? '.TWO' : '.TW'}`,
            'TW',
            sym
          ));
        if (q) {
          quotes[q.key] = q;
        } else if (dir && dir.price) {
          quotes[`TW:${sym}`] = {
            key: `TW:${sym}`,
            symbol: sym,
            market: 'TW',
            name: dir.name,
            price: dir.price,
            change: dir.change ?? undefined,
            exchange: dir.exchange,
            securityType: dir.securityType,
            source: '交易所收盤價',
          };
        }
      })
    );

    // Fetch US symbols via Yahoo Finance
    const uniqueUs = Array.from(new Set(usSymbols));
    await Promise.all(
      uniqueUs.map(async (sym) => {
        const q = await fetchYahooQuote(sym, 'US', sym);
        if (q) quotes[q.key] = q;
      })
    );

    res.json({
      quotes,
      fetchedAt: new Date().toISOString(),
    });
  });

  // 4. Historical OHLC + KD (9,3,3) Technical Indicator endpoint
  app.get('/api/chart/kd', async (req, res) => {
    await ensureDirectoryLoaded();
    const symbol = String(req.query.symbol ?? '').trim().toUpperCase();
    const market = String(req.query.market ?? 'TW').toUpperCase() === 'US' ? 'US' : 'TW';
    const interval = String(req.query.interval ?? '1d') === '1wk' ? '1wk' : '1d';
    const range = interval === '1wk' ? '2y' : '1y';

    if (!symbol) {
      res.status(400).json({ error: 'symbol is required' });
      return;
    }

    const candidates: string[] = [];
    if (market === 'TW') {
      const dir = directoryMap.get(symbol);
      if (dir?.exchange === 'otc') {
        candidates.push(`${symbol}.TWO`, `${symbol}.TW`);
      } else {
        candidates.push(`${symbol}.TW`, `${symbol}.TWO`);
      }
    } else {
      candidates.push(symbol);
    }

    interface YahooChartResult {
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }

    let rawChart: YahooChartResult | null = null;

    for (const ySym of candidates) {
      try {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          ySym
        )}?interval=${interval}&range=${range}`;
        const json = (await fetchJsonWithTimeout(url, 8000)) as {
          chart?: { result?: YahooChartResult[] };
        };
        const candidateRes = json?.chart?.result?.[0];
        if (candidateRes?.timestamp && candidateRes.timestamp.length > 0) {
          rawChart = candidateRes;
          break;
        }
      } catch {
        // Try next suffix
      }
    }

    if (!rawChart || !rawChart.timestamp) {
      res.status(404).json({ error: '無法取得歷史 K 線資料', bars: [] });
      return;
    }

    const timestamps = rawChart.timestamp;
    const q = rawChart.indicators?.quote?.[0] ?? {};
    const opens = q.open ?? [];
    const highs = q.high ?? [];
    const lows = q.low ?? [];
    const closes = q.close ?? [];
    const volumes = q.volume ?? [];

    interface OhlcBar {
      date: string;
      open: number;
      high: number;
      low: number;
      close: number;
      volume: number;
    }

    const ohlc: OhlcBar[] = [];
    for (let i = 0; i < timestamps.length; i++) {
      const h = highs[i];
      const l = lows[i];
      const c = closes[i];
      const o = opens[i] ?? c;
      const v = volumes[i];
      if (
        typeof h !== 'number' ||
        typeof l !== 'number' ||
        typeof c !== 'number' ||
        !Number.isFinite(h) ||
        !Number.isFinite(l) ||
        !Number.isFinite(c) ||
        c <= 0
      ) {
        continue;
      }
      const dateStr = new Date(timestamps[i] * 1000).toISOString().slice(0, 10);
      const safeVol = typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
      // Deduplicate same date keeping latest bar
      if (ohlc.length > 0 && ohlc[ohlc.length - 1].date === dateStr) {
        ohlc[ohlc.length - 1] = {
          date: dateStr,
          open: typeof o === 'number' && Number.isFinite(o) ? o : c,
          high: h,
          low: l,
          close: c,
          volume: safeVol,
        };
      } else {
        ohlc.push({
          date: dateStr,
          open: typeof o === 'number' && Number.isFinite(o) ? o : c,
          high: h,
          low: l,
          close: c,
          volume: safeVol,
        });
      }
    }

    if (ohlc.length === 0) {
      res.json({ symbol, market, interval, bars: [] });
      return;
    }

    // Standard Taiwan KD (9, 3, 3) calculation
    const period = 9;
    let prevK = 50;
    let prevD = 50;

    const kdBars = ohlc.map((bar, idx) => {
      const start = Math.max(0, idx - period + 1);
      let highest = -Infinity;
      let lowest = Infinity;
      for (let j = start; j <= idx; j++) {
        if (ohlc[j].high > highest) highest = ohlc[j].high;
        if (ohlc[j].low < lowest) lowest = ohlc[j].low;
      }
      const rsv =
        highest > lowest ? ((bar.close - lowest) / (highest - lowest)) * 100 : 50;
      const k = (2 / 3) * prevK + (1 / 3) * rsv;
      const d = (2 / 3) * prevD + (1 / 3) * k;
      prevK = k;
      prevD = d;

      const j = 3 * k - 2 * d;

      return {
        date: bar.date,
        open: Number(bar.open.toFixed(2)),
        high: Number(bar.high.toFixed(2)),
        low: Number(bar.low.toFixed(2)),
        close: Number(bar.close.toFixed(2)),
        volume: Math.round(bar.volume),
        rsv: Number(rsv.toFixed(2)),
        k: Number(k.toFixed(2)),
        d: Number(d.toFixed(2)),
        j: Number(j.toFixed(2)),
      };
    });

    res.json({
      symbol,
      market,
      interval,
      bars: kdBars,
      fetchedAt: new Date().toISOString(),
    });
  });

  // Mount Vite middleware in development, static dist in production
  const distPath = path.resolve(__dirname, 'dist');
  const distIndex = path.join(distPath, 'index.html');
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    try {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } catch {
      if (fs.existsSync(distPath)) {
        app.use(express.static(distPath));
        app.get('*', (_req, res) => {
          res.sendFile(distIndex);
        });
      }
    }
  } else if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(distIndex);
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`StockLedger server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
