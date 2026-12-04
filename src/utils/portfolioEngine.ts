import type {
  AppSettings,
  EnrichedTradeRecord,
  HoldingPosition,
  Market,
  PortfolioSummary,
  TimelinePoint,
  TradeRecord,
  TwSecurityType,
} from '../types/stock';

export function detectTwSecurityType(symbol: string, name = ''): TwSecurityType {
  const cleaned = symbol.trim().toUpperCase();
  if (cleaned.startsWith('00')) {
    if (
      cleaned.endsWith('B') ||
      /美債|公債|公司債|投等債|金融債|非投等債|國債|債券/.test(name)
    ) {
      return 'BOND_ETF';
    }
    return 'ETF';
  }
  return 'STOCK';
}

export function getSecurityTypeLabel(type: TwSecurityType): string {
  if (type === 'BOND_ETF') return '債券 ETF';
  if (type === 'ETF') return '台股 ETF';
  return '一般股票';
}

export function isTwEtfSymbol(symbol: string): boolean {
  return detectTwSecurityType(symbol) !== 'STOCK';
}

export function estimateTwFeeAndTax(
  type: 'BUY' | 'SELL' | 'DIVIDEND',
  market: Market,
  symbol: string,
  shares: number,
  price: number,
  discountOrSettings: number | AppSettings,
  explicitSecurityType?: TwSecurityType,
  stockName = ''
): {
  fee: number;
  tax: number;
  securityType: TwSecurityType;
  feeRatePct: number;
  taxRatePct: number;
  minFee: number;
} {
  const securityType =
    explicitSecurityType ?? detectTwSecurityType(symbol, stockName);

  const isEtf = securityType === 'ETF' || securityType === 'BOND_ETF';

  let discount = 0.28;
  let minFee = isEtf ? 1 : 20;

  if (typeof discountOrSettings === 'number') {
    discount = discountOrSettings;
  } else {
    discount = isEtf
      ? discountOrSettings.twEtfFeeDiscount ?? discountOrSettings.twFeeDiscount
      : discountOrSettings.twFeeDiscount;
    minFee = isEtf
      ? discountOrSettings.twEtfMinFee ?? 1
      : discountOrSettings.twMinFee ?? 20;
  }

  const feeRate = market === 'TW' ? 0.001425 * discount : 0;
  const taxRate =
    market === 'US' || type !== 'SELL'
      ? 0
      : securityType === 'BOND_ETF'
        ? 0
        : securityType === 'ETF'
          ? 0.001
          : 0.003;

  if (type === 'DIVIDEND' || market === 'US') {
    return {
      fee: 0,
      tax: 0,
      securityType,
      feeRatePct: 0,
      taxRatePct: 0,
      minFee: 0,
    };
  }

  const gross = shares * price;
  if (gross <= 0) {
    return {
      fee: 0,
      tax: 0,
      securityType,
      feeRatePct: feeRate * 100,
      taxRatePct: taxRate * 100,
      minFee,
    };
  }

  const rawFee = Math.floor(gross * feeRate);
  const fee = discount <= 0 ? 0 : Math.max(minFee, rawFee);
  const tax = type === 'SELL' ? Math.floor(gross * taxRate) : 0;

  return {
    fee,
    tax,
    securityType,
    feeRatePct: feeRate * 100,
    taxRatePct: taxRate * 100,
    minFee,
  };
}

export function computePortfolio(
  trades: TradeRecord[],
  marketPrices: Record<string, number>,
  settings: AppSettings
): {
  enrichedTrades: EnrichedTradeRecord[];
  holdings: HoldingPosition[];
  closedPositions: HoldingPosition[];
  timeline: TimelinePoint[];
  summary: PortfolioSummary;
} {
  const sorted = [...trades].sort((a, b) => {
    const dateDiff = a.date.localeCompare(b.date);
    if (dateDiff !== 0) return dateDiff;
    return a.createdAt - b.createdAt;
  });

  interface MutablePos {
    symbol: string;
    name: string;
    market: Market;
    securityType: TwSecurityType;
    shares: number;
    costBasis: number;
    realizedPnl: number;
    dividendIncome: number;
    totalInvestedHistorical: number;
    lastTradeDate: string;
    lastPrice: number;
  }

  const posMap = new Map<string, MutablePos>();
  const enrichedTrades: EnrichedTradeRecord[] = [];
  let closedTradesCount = 0;
  let winningTradesCount = 0;

  interface DailyState {
    investedCapitalTwd: number;
    bookValueAtCostTwd: number;
    realizedPlusDivTwd: number;
  }
  const dailyStates = new Map<string, DailyState>();

  const getRate = (market: Market) => (market === 'US' ? settings.usdToTwd : 1);

  for (const t of sorted) {
    const cleanSymbol = t.symbol.trim().toUpperCase();
    const key = `${t.market}:${cleanSymbol}`;
    const detectedType =
      t.securityType ?? detectTwSecurityType(cleanSymbol, t.name);

    let pos = posMap.get(key);
    if (!pos) {
      pos = {
        symbol: cleanSymbol,
        name: t.name.trim() || cleanSymbol,
        market: t.market,
        securityType: detectedType,
        shares: 0,
        costBasis: 0,
        realizedPnl: 0,
        dividendIncome: 0,
        totalInvestedHistorical: 0,
        lastTradeDate: t.date,
        lastPrice: t.price,
      };
      posMap.set(key, pos);
    } else {
      if (t.name.trim()) pos.name = t.name.trim();
      if (t.securityType) pos.securityType = t.securityType;
    }
    pos.lastTradeDate = t.date;

    const grossAmount = t.shares * t.price;

    if (t.type === 'BUY') {
      const totalBuyOutflow = grossAmount + t.fee + t.tax;
      pos.shares += t.shares;
      pos.costBasis += totalBuyOutflow;
      pos.totalInvestedHistorical += totalBuyOutflow;
      pos.lastPrice = t.price;

      enrichedTrades.push({
        ...t,
        symbol: pos.symbol,
        securityType: pos.securityType,
        grossAmount,
        netCashFlow: -totalBuyOutflow,
        avgCostAtTrade: pos.shares > 0 ? pos.costBasis / pos.shares : 0,
      });
    } else if (t.type === 'SELL') {
      const avgCostBefore = pos.shares > 0 ? pos.costBasis / pos.shares : 0;
      const soldShares = Math.min(t.shares, pos.shares > 0 ? pos.shares : t.shares);
      const soldCostBasis = avgCostBefore * soldShares;
      const netProceeds = grossAmount - t.fee - t.tax;
      const realizedPnl = netProceeds - soldCostBasis;
      const realizedReturnPct = soldCostBasis > 0 ? (realizedPnl / soldCostBasis) * 100 : 0;

      pos.shares = Math.max(0, pos.shares - t.shares);
      pos.costBasis = Math.max(0, pos.costBasis - soldCostBasis);
      if (pos.shares === 0) {
        pos.costBasis = 0;
      }
      pos.realizedPnl += realizedPnl;
      pos.lastPrice = t.price;

      closedTradesCount += 1;
      if (realizedPnl >= 0) winningTradesCount += 1;

      enrichedTrades.push({
        ...t,
        symbol: pos.symbol,
        securityType: pos.securityType,
        grossAmount,
        netCashFlow: netProceeds,
        realizedPnl,
        realizedReturnPct,
        avgCostAtTrade: avgCostBefore,
      });
    } else {
      const netDividend = grossAmount - t.fee - t.tax;
      pos.dividendIncome += netDividend;

      enrichedTrades.push({
        ...t,
        symbol: pos.symbol,
        securityType: pos.securityType,
        grossAmount,
        netCashFlow: netDividend,
      });
    }

    let bookCostTwd = 0;
    let marketValAtTradeTwd = 0;
    let realizedDivTwd = 0;

    posMap.forEach((p) => {
      const rate = getRate(p.market);
      bookCostTwd += p.costBasis * rate;
      marketValAtTradeTwd += p.shares * p.lastPrice * rate;
      realizedDivTwd += (p.realizedPnl + p.dividendIncome) * rate;
    });

    dailyStates.set(t.date, {
      investedCapitalTwd: bookCostTwd,
      bookValueAtCostTwd: marketValAtTradeTwd,
      realizedPlusDivTwd: realizedDivTwd,
    });
  }

  let totalMarketValueTwd = 0;
  let totalCostBasisTwd = 0;
  let totalRealizedPnlTwd = 0;
  let totalDividendIncomeTwd = 0;
  let totalHistoricalInvestedTwd = 0;
  let twValueTwd = 0;
  let usValueTwd = 0;

  const rawPositions: HoldingPosition[] = [];

  posMap.forEach((p, key) => {
    const rate = getRate(p.market);
    const currentPrice = marketPrices[key] ?? marketPrices[p.symbol] ?? p.lastPrice;
    const avgCost = p.shares > 0 ? p.costBasis / p.shares : 0;
    const marketValue = p.shares * currentPrice;
    const unrealizedPnl = p.shares > 0 ? marketValue - p.costBasis : 0;
    const unrealizedReturnPct = p.costBasis > 0 ? (unrealizedPnl / p.costBasis) * 100 : 0;
    const totalPnl = unrealizedPnl + p.realizedPnl + p.dividendIncome;
    const totalReturnPct =
      p.totalInvestedHistorical > 0 ? (totalPnl / p.totalInvestedHistorical) * 100 : 0;

    const marketValueTwd = marketValue * rate;
    const totalCostBasisTwdItem = p.costBasis * rate;
    const unrealizedPnlTwd = unrealizedPnl * rate;
    const realizedPnlTwd = p.realizedPnl * rate;
    const dividendIncomeTwd = p.dividendIncome * rate;
    const totalPnlTwd = totalPnl * rate;

    totalMarketValueTwd += marketValueTwd;
    totalCostBasisTwd += totalCostBasisTwdItem;
    totalRealizedPnlTwd += realizedPnlTwd;
    totalDividendIncomeTwd += dividendIncomeTwd;
    totalHistoricalInvestedTwd += p.totalInvestedHistorical * rate;

    if (p.market === 'TW') twValueTwd += marketValueTwd;
    else usValueTwd += marketValueTwd;

    rawPositions.push({
      symbol: p.symbol,
      name: p.name,
      market: p.market,
      securityType: p.securityType,
      shares: p.shares,
      avgCost,
      totalCostBasis: p.costBasis,
      currentPrice,
      marketValue,
      marketValueTwd,
      totalCostBasisTwd: totalCostBasisTwdItem,
      unrealizedPnl,
      unrealizedPnlTwd,
      unrealizedReturnPct,
      realizedPnl: p.realizedPnl,
      realizedPnlTwd,
      dividendIncome: p.dividendIncome,
      dividendIncomeTwd,
      totalPnl,
      totalPnlTwd,
      totalInvestedHistorical: p.totalInvestedHistorical,
      totalReturnPct,
      allocationPct: 0,
      lastTradeDate: p.lastTradeDate,
    });
  });

  const holdings = rawPositions
    .filter((h) => h.shares > 0.00001)
    .map((h) => ({
      ...h,
      allocationPct: totalMarketValueTwd > 0 ? (h.marketValueTwd / totalMarketValueTwd) * 100 : 0,
    }))
    .sort((a, b) => b.marketValueTwd - a.marketValueTwd);

  const closedPositions = rawPositions
    .filter((h) => h.shares <= 0.00001)
    .sort((a, b) => b.lastTradeDate.localeCompare(a.lastTradeDate));

  const totalUnrealizedPnlTwd = totalMarketValueTwd - totalCostBasisTwd;
  const totalUnrealizedReturnPct =
    totalCostBasisTwd > 0 ? (totalUnrealizedPnlTwd / totalCostBasisTwd) * 100 : 0;
  const totalNetPnlTwd = totalUnrealizedPnlTwd + totalRealizedPnlTwd + totalDividendIncomeTwd;
  const totalReturnPct =
    totalHistoricalInvestedTwd > 0 ? (totalNetPnlTwd / totalHistoricalInvestedTwd) * 100 : 0;

  const timeline: TimelinePoint[] = [];
  const sortedDates = Array.from(dailyStates.keys()).sort();
  for (const d of sortedDates) {
    const snap = dailyStates.get(d)!;
    const totalPnl =
      snap.bookValueAtCostTwd - snap.investedCapitalTwd + snap.realizedPlusDivTwd;
    const retPct =
      snap.investedCapitalTwd > 0 ? (totalPnl / snap.investedCapitalTwd) * 100 : 0;
    timeline.push({
      date: d,
      label: d.slice(5),
      investedCapitalTwd: Math.round(snap.investedCapitalTwd),
      marketValueTwd: Math.round(snap.bookValueAtCostTwd),
      realizedPlusDivTwd: Math.round(snap.realizedPlusDivTwd),
      totalPnlTwd: Math.round(totalPnl),
      returnPct: retPct,
    });
  }

  if (sorted.length > 0) {
    const todayStr = new Date().toISOString().slice(0, 10);
    const livePoint: TimelinePoint = {
      date: todayStr,
      label: '即時',
      investedCapitalTwd: Math.round(totalCostBasisTwd),
      marketValueTwd: Math.round(totalMarketValueTwd),
      realizedPlusDivTwd: Math.round(totalRealizedPnlTwd + totalDividendIncomeTwd),
      totalPnlTwd: Math.round(totalNetPnlTwd),
      returnPct: totalReturnPct,
    };
    if (timeline.length > 0 && timeline[timeline.length - 1].date === todayStr) {
      timeline[timeline.length - 1] = livePoint;
    } else {
      timeline.push(livePoint);
    }
  }

  return {
    enrichedTrades: enrichedTrades.reverse(),
    holdings,
    closedPositions,
    timeline,
    summary: {
      totalMarketValueTwd,
      totalCostBasisTwd,
      totalUnrealizedPnlTwd,
      totalUnrealizedReturnPct,
      totalRealizedPnlTwd,
      totalDividendIncomeTwd,
      totalNetPnlTwd,
      totalHistoricalInvestedTwd,
      totalReturnPct,
      winRatePct: closedTradesCount > 0 ? (winningTradesCount / closedTradesCount) * 100 : 0,
      closedTradesCount,
      winningTradesCount,
      holdingsCount: holdings.length,
      twWeightPct: totalMarketValueTwd > 0 ? (twValueTwd / totalMarketValueTwd) * 100 : 0,
      usWeightPct: totalMarketValueTwd > 0 ? (usValueTwd / totalMarketValueTwd) * 100 : 0,
    },
  };
}

export function formatCurrency(
  value: number,
  currency: 'TWD' | 'USD' = 'TWD',
  options?: { signed?: boolean; compact?: boolean; decimals?: number }
): string {
  const abs = Math.abs(value);
  const decimals = options?.decimals ?? (currency === 'USD' ? 2 : 0);
  let formatted = '';

  if (options?.compact && abs >= 1000000) {
    formatted =
      currency === 'USD'
        ? `$${(abs / 1000000).toFixed(2)}M`
        : `NT$${(abs / 10000).toFixed(1)}萬`;
  } else {
    const numStr = abs.toLocaleString('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    formatted = currency === 'USD' ? `$${numStr}` : `NT$${numStr}`;
  }

  if (options?.signed) {
    if (value > 0.0001) return `+${formatted}`;
    if (value < -0.0001) return `-${formatted}`;
    return formatted;
  }
  return value < -0.0001 ? `-${formatted}` : formatted;
}

export function formatPercent(value: number, signed = true): string {
  const abs = Math.abs(value).toFixed(2);
  if (!signed) return `${abs}%`;
  if (value > 0.001) return `+${abs}%`;
  if (value < -0.001) return `-${abs}%`;
  return `0.00%`;
}

export function exportTradesToCSV(trades: TradeRecord[]): string {
  const headers = ['日期', '市場', '代號', '名稱', '類型', '股數', '單價', '手續費', '交易稅', '備註'];
  const escape = (v: string | number | undefined) => {
    const s = String(v ?? '');
    if (s.includes(',') || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const rows = trades
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((t) =>
      [t.date, t.market, t.symbol, t.name, t.type, t.shares, t.price, t.fee, t.tax, t.note ?? '']
        .map(escape)
        .join(',')
    );
  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}

export function parseCSVToTrades(csvText: string): TradeRecord[] {
  const clean = csvText.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];
  const lines = clean.split(/\r?\n/);
  if (lines.length < 2) return [];

  const parsed: TradeRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let c = 0; c < line.length; c++) {
      const ch = line[c];
      if (ch === '"') {
        if (inQuotes && line[c + 1] === '"') {
          cur += '"';
          c++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cols.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    cols.push(cur.trim());

    if (cols.length < 7) continue;
    const [date, marketRaw, symbol, name, typeRaw, sharesRaw, priceRaw, feeRaw, taxRaw, note] = cols;
    const market: Market = marketRaw === 'US' ? 'US' : 'TW';
    const type =
      typeRaw === 'SELL' ? 'SELL' : typeRaw === 'DIVIDEND' ? 'DIVIDEND' : 'BUY';
    const shares = parseFloat(sharesRaw);
    const price = parseFloat(priceRaw);
    if (!date || !symbol || isNaN(shares) || isNaN(price)) continue;

    const cleanSym = symbol.toUpperCase();
    parsed.push({
      id: `imp-${Date.now()}-${i}`,
      date,
      market,
      symbol: cleanSym,
      name: name || cleanSym,
      securityType: market === 'TW' ? detectTwSecurityType(cleanSym, name) : 'STOCK',
      type,
      shares,
      price,
      fee: parseFloat(feeRaw) || 0,
      tax: parseFloat(taxRaw) || 0,
      note: note || undefined,
      createdAt: Date.now() + i,
    });
  }
  return parsed;
}

export interface CostAnalysisStep {
  tradeId: string;
  date: string;
  type: 'BUY' | 'SELL' | 'DIVIDEND';
  shares: number;
  price: number;
  fee: number;
  tax: number;
  grossAmount: number;
  sharesBefore: number;
  sharesAfter: number;
  costBasisBefore: number;
  costBasisAfter: number;
  avgCostBefore: number;
  avgCostAfter: number;
  costDelta: number;
  realizedPnl?: number;
  dividendNet?: number;
  note?: string;
}

export interface CostBasisAnalysis {
  symbol: string;
  name: string;
  market: Market;
  securityType: TwSecurityType;
  currentShares: number;
  currentAvgCost: number;
  currentCostBasis: number;
  currentPrice: number;
  totalBuyGross: number;
  totalBuyFees: number;
  totalDividends: number;
  totalRealizedPnl: number;
  dividendAdjustedAvgCost: number;
  breakevenSellPrice: number;
  sellFeeRatePct: number;
  sellTaxRatePct: number;
  steps: CostAnalysisStep[];
}

export function buildCostBasisAnalysis(
  trades: TradeRecord[],
  symbol: string,
  market: Market,
  currentPrice: number,
  settings: AppSettings
): CostBasisAnalysis {
  const cleanSym = symbol.trim().toUpperCase();
  const matching = trades
    .filter(
      (t) => t.market === market && t.symbol.trim().toUpperCase() === cleanSym
    )
    .sort((a, b) => {
      const diff = a.date.localeCompare(b.date);
      if (diff !== 0) return diff;
      return a.createdAt - b.createdAt;
    });

  let name = cleanSym;
  let securityType: TwSecurityType = detectTwSecurityType(cleanSym, '');
  let shares = 0;
  let costBasis = 0;
  let totalBuyGross = 0;
  let totalBuyFees = 0;
  let totalDividends = 0;
  let totalRealizedPnl = 0;

  const steps: CostAnalysisStep[] = [];

  for (const t of matching) {
    if (t.name.trim()) name = t.name.trim();
    if (t.securityType) securityType = t.securityType;
    else securityType = detectTwSecurityType(cleanSym, name);

    const sharesBefore = shares;
    const costBasisBefore = costBasis;
    const avgCostBefore = sharesBefore > 0 ? costBasisBefore / sharesBefore : 0;
    const grossAmount = t.shares * t.price;

    if (t.type === 'BUY') {
      const costDelta = grossAmount + t.fee + t.tax;
      shares += t.shares;
      costBasis += costDelta;
      totalBuyGross += grossAmount;
      totalBuyFees += t.fee + t.tax;
      const avgCostAfter = shares > 0 ? costBasis / shares : 0;

      steps.push({
        tradeId: t.id,
        date: t.date,
        type: 'BUY',
        shares: t.shares,
        price: t.price,
        fee: t.fee,
        tax: t.tax,
        grossAmount,
        sharesBefore,
        sharesAfter: shares,
        costBasisBefore,
        costBasisAfter: costBasis,
        avgCostBefore,
        avgCostAfter,
        costDelta,
        note: t.note,
      });
    } else if (t.type === 'SELL') {
      const soldShares = Math.min(t.shares, sharesBefore > 0 ? sharesBefore : t.shares);
      const costRelieved = avgCostBefore * soldShares;
      const netProceeds = grossAmount - t.fee - t.tax;
      const realizedPnl = netProceeds - costRelieved;

      shares = Math.max(0, shares - t.shares);
      costBasis = shares === 0 ? 0 : Math.max(0, costBasis - costRelieved);
      totalRealizedPnl += realizedPnl;
      const avgCostAfter = shares > 0 ? costBasis / shares : 0;

      steps.push({
        tradeId: t.id,
        date: t.date,
        type: 'SELL',
        shares: t.shares,
        price: t.price,
        fee: t.fee,
        tax: t.tax,
        grossAmount,
        sharesBefore,
        sharesAfter: shares,
        costBasisBefore,
        costBasisAfter: costBasis,
        avgCostBefore,
        avgCostAfter,
        costDelta: -costRelieved,
        realizedPnl,
        note: t.note,
      });
    } else {
      const netDiv = grossAmount - t.fee - t.tax;
      totalDividends += netDiv;
      const avgCostAfter = shares > 0 ? costBasis / shares : 0;

      steps.push({
        tradeId: t.id,
        date: t.date,
        type: 'DIVIDEND',
        shares: t.shares,
        price: t.price,
        fee: t.fee,
        tax: t.tax,
        grossAmount,
        sharesBefore,
        sharesAfter: shares,
        costBasisBefore,
        costBasisAfter: costBasis,
        avgCostBefore,
        avgCostAfter,
        costDelta: 0,
        dividendNet: netDiv,
        note: t.note,
      });
    }
  }

  const currentAvgCost = shares > 0 ? costBasis / shares : 0;
  const dividendAdjustedAvgCost =
    shares > 0 ? Math.max(0, (costBasis - totalDividends) / shares) : 0;

  // Estimate breakeven sell price factoring sell fee & tax
  const isEtf = securityType === 'ETF' || securityType === 'BOND_ETF';
  const sellDiscount =
    market === 'TW'
      ? isEtf
        ? settings.twEtfFeeDiscount ?? settings.twFeeDiscount
        : settings.twFeeDiscount
      : 0;
  const sellFeeRate = market === 'TW' ? 0.001425 * sellDiscount : 0;
  const sellTaxRate =
    market === 'TW'
      ? securityType === 'BOND_ETF'
        ? 0
        : securityType === 'ETF'
          ? 0.001
          : 0.003
      : 0;

  const denom = 1 - sellFeeRate - sellTaxRate;
  const breakevenSellPrice =
    shares > 0 && denom > 0 ? currentAvgCost / denom : currentAvgCost;

  return {
    symbol: cleanSym,
    name,
    market,
    securityType,
    currentShares: shares,
    currentAvgCost,
    currentCostBasis: costBasis,
    currentPrice,
    totalBuyGross,
    totalBuyFees,
    totalDividends,
    totalRealizedPnl,
    dividendAdjustedAvgCost,
    breakevenSellPrice,
    sellFeeRatePct: sellFeeRate * 100,
    sellTaxRatePct: sellTaxRate * 100,
    steps,
  };
}

