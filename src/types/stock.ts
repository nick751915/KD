export type Market = 'TW' | 'US';

export type TradeType = 'BUY' | 'SELL' | 'DIVIDEND';

export type ColorConvention = 'TW' | 'US';

export type TwSecurityType = 'STOCK' | 'ETF' | 'BOND_ETF';

export interface TwSearchResult {
  code: string;
  name: string;
  exchange: 'tse' | 'otc';
  securityType: TwSecurityType;
  price: number | null;
  change: number | null;
}

export interface QuoteMeta {
  price: number;
  previousClose?: number;
  change?: number;
  changePct?: number;
  name?: string;
  exchange?: 'tse' | 'otc';
  securityType?: TwSecurityType;
  source: string;
  time?: string;
  manual?: boolean;
}

export interface TradeRecord {
  id: string;
  date: string; // YYYY-MM-DD
  symbol: string;
  name: string;
  market: Market;
  securityType?: TwSecurityType;
  type: TradeType;
  shares: number;
  price: number;
  fee: number;
  tax: number;
  note?: string;
  createdAt: number;
}

export interface EnrichedTradeRecord extends TradeRecord {
  grossAmount: number;
  netCashFlow: number; // negative = cash outflow (buy), positive = cash inflow (sell/dividend)
  realizedPnl?: number;
  realizedReturnPct?: number;
  avgCostAtTrade?: number;
}

export interface HoldingPosition {
  symbol: string;
  name: string;
  market: Market;
  securityType: TwSecurityType;
  shares: number;
  avgCost: number; // native currency per share
  totalCostBasis: number; // native currency
  currentPrice: number; // native currency
  marketValue: number; // native currency
  marketValueTwd: number;
  totalCostBasisTwd: number;
  unrealizedPnl: number; // native currency
  unrealizedPnlTwd: number;
  unrealizedReturnPct: number;
  realizedPnl: number; // native currency
  realizedPnlTwd: number;
  dividendIncome: number; // native currency
  dividendIncomeTwd: number;
  totalPnl: number; // native currency (unrealized + realized + dividend)
  totalPnlTwd: number;
  totalInvestedHistorical: number; // cumulative buy cost in native currency
  totalReturnPct: number;
  allocationPct: number;
  lastTradeDate: string;
}

export interface TimelinePoint {
  date: string;
  label: string;
  investedCapitalTwd: number;
  marketValueTwd: number;
  realizedPlusDivTwd: number;
  totalPnlTwd: number;
  returnPct: number;
}

export interface PortfolioSummary {
  totalMarketValueTwd: number;
  totalCostBasisTwd: number;
  totalUnrealizedPnlTwd: number;
  totalUnrealizedReturnPct: number;
  totalRealizedPnlTwd: number;
  totalDividendIncomeTwd: number;
  totalNetPnlTwd: number;
  totalHistoricalInvestedTwd: number;
  totalReturnPct: number;
  winRatePct: number;
  closedTradesCount: number;
  winningTradesCount: number;
  holdingsCount: number;
  twWeightPct: number;
  usWeightPct: number;
}

export interface AppSettings {
  usdToTwd: number;
  colorConvention: ColorConvention;
  twFeeDiscount: number; // 一般個股手續費折數 e.g. 0.28 = 2.8折
  twEtfFeeDiscount: number; // ETF 手續費折數 e.g. 0.28 = 2.8折, 0.1 = 1折
  twMinFee: number; // 一般個股最低手續費 (預設 20)
  twEtfMinFee: number; // ETF 最低手續費 (預設 1 或 20)
  autoSyncQuotes: boolean;
  theme: 'light' | 'dark';
}
