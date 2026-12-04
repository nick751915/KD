import type { HoldingPosition, Market } from '../types/stock';

export interface KDBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  rsv: number;
  k: number;
  d: number;
  j?: number;
}

export interface EnrichedBar extends KDBar {
  volume: number;
  j: number;
  ma5: number;
  ma20: number;
  ma20Up: boolean;
  volMa5: number;
  rollingDragon: number;
  rollingTiger: number;
}

export type SignalTier =
  | 'RESONANCE' // 虎買 / 龍賣
  | 'ZONE_KD' // 低買 / 高賣
  | 'PRO_ENTRY' // 背離買點 / 右側確認買點
  | 'VOL_SELL' // 高檔爆量避險賣
  | 'MA_BREAK' // 鈍化後失守5日線賣
  | 'STOP_LOSS' // 跌破結構停損
  | 'WARNING' // 追高 / 殺低警示
  | 'NORMAL'; // 一般交叉

export interface KDSignal {
  date: string;
  visibleIndex: number;
  action: 'BUY' | 'SELL';
  strength: 'KEY' | 'NORMAL';
  tier: SignalTier;
  title: string;
  shortTag: string;
  reason: string;
  price: number;
  k: number;
  d: number;
  j: number;
  stopPrice: number | null;
  riskReward: number | null;
  pairReturnPct: number | null;
}

export interface SwingTrade {
  entryDate: string;
  entryPrice: number;
  entryTitle: string;
  exitDate: string | null;
  exitPrice: number;
  exitTitle: string | null;
  returnPct: number;
  holdingBars: number;
  isOpen: boolean;
  stopPrice: number | null;
}

export interface DragonTigerLevels {
  maxHigh: number;
  minLow: number;
  maxHighIdx: number;
  minLowIdx: number;
  dragonPrice: number;
  tigerPrice: number;
  staticDragon: number;
  staticTiger: number;
}

export type KDInterval = '1d' | '1wk';
export type KDWindow = '1M' | '3M' | '6M' | '1Y';
export type SignalFilterMode = 'PRO' | 'KEY' | 'ALL';

export type AlertRuleCondition = 'ABOVE_PRICE' | 'BELOW_PRICE';

export interface PriceAlertRule {
  id: string;
  symbol: string;
  name: string;
  market: Market;
  condition: AlertRuleCondition;
  targetPrice: number;
  enabled: boolean;
  createdAt: number;
}

export interface AlertChannelConfig {
  autoScanSignals: boolean;
  scanInterval: KDInterval;
  scanMode: 'PRO' | 'KEY';
  pushEnabled: boolean;
  notifyDragonTigerProximity: boolean;
}

export interface TriggeredAlert {
  id: string;
  symbol: string;
  name: string;
  market: Market;
  category: 'KD_SIGNAL' | 'PRICE_TARGET' | 'DRAGON_TIGER';
  action: 'BUY' | 'SELL' | 'STOP' | 'WATCH';
  title: string;
  message: string;
  price: number;
  signalDate: string;
  createdAt: number;
  read: boolean;
  k?: number;
  d?: number;
  j?: number;
  dragonPrice?: number;
  tigerPrice?: number;
  stopPrice?: number | null;
}

export interface HoldingScanSummary {
  symbol: string;
  name: string;
  market: Market;
  latestDate: string;
  latestClose: number;
  k: number;
  d: number;
  j: number;
  dragonPrice: number;
  tigerPrice: number;
  openStopPrice: number | null;
  latestSignal: KDSignal | null;
  isLatestBarSignal: boolean;
  recentSignals: KDSignal[];
  proximityNote: string | null;
}

export function enrichKdBars(rawBars: KDBar[], interval: KDInterval): EnrichedBar[] {
  if (rawBars.length === 0) return [];
  const lookback = interval === '1wk' ? 20 : 40;
  const result: EnrichedBar[] = [];

  for (let i = 0; i < rawBars.length; i++) {
    const b = rawBars[i];
    const vol = typeof b.volume === 'number' ? b.volume : 0;
    const j =
      typeof b.j === 'number' ? b.j : Number((3 * b.k - 2 * b.d).toFixed(2));

    const s5 = Math.max(0, i - 4);
    let sum5 = 0;
    let volSum5 = 0;
    for (let k = s5; k <= i; k++) {
      sum5 += rawBars[k].close;
      volSum5 += typeof rawBars[k].volume === 'number' ? rawBars[k].volume! : 0;
    }
    const ma5 = sum5 / (i - s5 + 1);
    const volMa5 = volSum5 / (i - s5 + 1);

    const s20 = Math.max(0, i - 19);
    let sum20 = 0;
    for (let k = s20; k <= i; k++) {
      sum20 += rawBars[k].close;
    }
    const ma20 = sum20 / (i - s20 + 1);
    const prevMa20 = i > 0 ? result[i - 1].ma20 : ma20;
    const ma20Up = ma20 >= prevMa20;

    // Zero-lookahead rolling Dragon/Tiger window [i - lookback + 1 .. i]
    const ws = Math.max(0, i - lookback + 1);
    let rHigh = -Infinity;
    let rLow = Infinity;
    let obSum = 0;
    let obCount = 0;
    let osSum = 0;
    let osCount = 0;

    for (let k = ws; k <= i; k++) {
      const rb = rawBars[k];
      const rj = typeof rb.j === 'number' ? rb.j : 3 * rb.k - 2 * rb.d;
      if (rb.high > rHigh) rHigh = rb.high;
      if (rb.low < rLow) rLow = rb.low;
      if (rb.k >= 75 || rj >= 85) {
        obSum += rb.close;
        obCount++;
      }
      if (rb.k <= 25 || rj <= 15) {
        osSum += rb.close;
        osCount++;
      }
    }

    const rRange = Math.max(0.01, rHigh - rLow);
    let rollingDragon =
      obCount >= 2 ? obSum / obCount : rLow + 0.82 * rRange;
    let rollingTiger =
      osCount >= 2 ? osSum / osCount : rLow + 0.25 * rRange;

    rollingDragon = Math.max(
      rLow + 0.62 * rRange,
      Math.min(rHigh - 0.06 * rRange, rollingDragon)
    );
    rollingTiger = Math.min(
      rLow + 0.38 * rRange,
      Math.max(rLow + 0.06 * rRange, rollingTiger)
    );
    if (rollingDragon <= rollingTiger) {
      rollingDragon = rLow + 0.82 * rRange;
      rollingTiger = rLow + 0.25 * rRange;
    }

    result.push({
      ...b,
      volume: vol,
      j,
      ma5,
      ma20,
      ma20Up,
      volMa5,
      rollingDragon,
      rollingTiger,
    });
  }

  return result;
}

export function getVisibleKdSlice(
  bars: EnrichedBar[],
  interval: KDInterval,
  windowSize: KDWindow
): { startIdx: number; visibleBars: EnrichedBar[] } {
  if (bars.length === 0) return { startIdx: 0, visibleBars: [] };
  let count = 65;
  if (interval === '1d') {
    if (windowSize === '1M') count = 23;
    else if (windowSize === '3M') count = 65;
    else if (windowSize === '6M') count = 130;
    else count = bars.length;
  } else {
    if (windowSize === '1M') count = 12;
    else if (windowSize === '3M') count = 26;
    else if (windowSize === '6M') count = 52;
    else count = bars.length;
  }
  const startIdx = Math.max(0, bars.length - Math.min(count, bars.length));
  return {
    startIdx,
    visibleBars: bars.slice(startIdx),
  };
}

export function computeDragonTigerLevels(
  visibleBars: EnrichedBar[]
): DragonTigerLevels | null {
  if (visibleBars.length === 0) return null;

  let maxHigh = -Infinity;
  let minLow = Infinity;
  let maxHighIdx = 0;
  let minLowIdx = 0;

  visibleBars.forEach((b, idx) => {
    if (b.high > maxHigh) {
      maxHigh = b.high;
      maxHighIdx = idx;
    }
    if (b.low < minLow) {
      minLow = b.low;
      minLowIdx = idx;
    }
  });

  const rawRange = Math.max(0.01, maxHigh - minLow);
  const overboughtCloses = visibleBars
    .filter((b) => b.k >= 75 || b.j >= 85)
    .map((b) => b.close);
  const oversoldCloses = visibleBars
    .filter((b) => b.k <= 25 || b.j <= 15)
    .map((b) => b.close);

  let dragonPrice =
    overboughtCloses.length >= 2
      ? overboughtCloses.reduce((a, b) => a + b, 0) / overboughtCloses.length
      : minLow + rawRange * 0.82;
  let tigerPrice =
    oversoldCloses.length >= 2
      ? oversoldCloses.reduce((a, b) => a + b, 0) / oversoldCloses.length
      : minLow + rawRange * 0.25;

  dragonPrice = Math.max(
    minLow + rawRange * 0.62,
    Math.min(maxHigh - rawRange * 0.06, dragonPrice)
  );
  tigerPrice = Math.min(
    minLow + rawRange * 0.38,
    Math.max(minLow + rawRange * 0.06, tigerPrice)
  );
  if (dragonPrice <= tigerPrice) {
    dragonPrice = minLow + rawRange * 0.82;
    tigerPrice = minLow + rawRange * 0.25;
  }

  return {
    maxHigh,
    minLow,
    maxHighIdx,
    minLowIdx,
    dragonPrice,
    tigerPrice,
    staticDragon: dragonPrice,
    staticTiger: tigerPrice,
  };
}

export function computeProSignals(
  bars: EnrichedBar[],
  visibleBars: EnrichedBar[],
  visibleStartIdx: number
): { signals: KDSignal[]; openStopPrice: number | null } {
  if (visibleBars.length === 0) {
    return { signals: [], openStopPrice: null };
  }

  const signals: KDSignal[] = [];
  let openPos: {
    date: string;
    price: number;
    stopPrice: number;
    vIdx: number;
    title: string;
  } | null = null;
  let pendingCrossAge = 99;
  let pendingBaseTag: '虎買' | '低買' = '低買';

  for (let vIdx = 0; vIdx < visibleBars.length; vIdx++) {
    const gIdx = visibleStartIdx + vIdx;
    if (gIdx <= 1) continue;
    const prev = bars[gIdx - 1];
    const curr = visibleBars[vIdx];

    if (prev.k <= prev.d && curr.k > curr.d && curr.k < 65) {
      pendingCrossAge = 0;
      pendingBaseTag =
        curr.low <= curr.rollingTiger * 1.015 ||
        curr.close <= curr.rollingTiger * 1.015
          ? '虎買'
          : '低買';
    } else if (curr.k > curr.d && curr.k < 65) {
      pendingCrossAge++;
    } else {
      pendingCrossAge = 99;
    }

    if (!openPos) {
      const isJReversal =
        prev.j < 0 &&
        curr.j > prev.j &&
        curr.k < 35 &&
        curr.close <= curr.rollingTiger * 1.03;

      const isKdSetup = pendingCrossAge <= 3 && curr.k > curr.d;
      if (!isKdSetup && !isJReversal) continue;

      const body = Math.abs(curr.close - curr.open);
      const lowerWick = Math.min(curr.open, curr.close) - curr.low;
      const candleOk = curr.close >= curr.open || lowerWick >= body * 1.1;

      const rightSideOk =
        curr.close >= curr.ma5 * 0.992 || curr.close > prev.high;

      const volOk = curr.volMa5 <= 0 || curr.volume >= curr.volMa5 * 0.75;

      const trendOk =
        curr.ma20Up || curr.k < 45 || curr.close <= curr.rollingTiger * 1.02;

      const notAtDragon = curr.close < curr.rollingDragon * 0.98;

      if (!(candleOk && rightSideOk && volOk && trendOk && notAtDragon)) {
        continue;
      }

      const prev2 = bars[Math.max(0, gIdx - 2)];
      const recent3Low = Math.min(curr.low, prev.low, prev2.low);
      const stopPrice = Math.max(
        curr.close * 0.94,
        Math.min(recent3Low * 0.995, curr.close * 0.985)
      );
      const reward = curr.rollingDragon - curr.close;
      const risk = Math.max(0.01, curr.close - stopPrice);
      const rr = reward / risk;
      const minRR = curr.close <= curr.rollingTiger * 1.02 ? 1.0 : 1.2;
      if (rr < minRR) continue;

      const usedKdCross = isKdSetup;
      const shortTag = usedKdCross ? pendingBaseTag : '背買';
      const title =
        shortTag === '虎買'
          ? '虎線右側確認買'
          : shortTag === '低買'
            ? '低檔確認買點'
            : '超跌背離買點';
      const reason = `${
        curr.ma20Up ? '月線上彎' : '低檔反彈'
      } · 站回MA5 · 停損${stopPrice.toFixed(2)} (R:R ${rr.toFixed(1)}x)`;

      openPos = {
        date: curr.date,
        price: curr.close,
        stopPrice,
        vIdx,
        title,
      };
      pendingCrossAge = 99;

      signals.push({
        date: curr.date,
        visibleIndex: vIdx,
        action: 'BUY',
        strength: 'KEY',
        tier: shortTag === '虎買' ? 'RESONANCE' : 'PRO_ENTRY',
        title,
        shortTag,
        reason,
        price: curr.close,
        k: curr.k,
        d: curr.d,
        j: curr.j,
        stopPrice,
        riskReward: rr,
        pairReturnPct: null,
      });
    } else {
      if (curr.close < openPos.stopPrice) {
        const ret = ((curr.close - openPos.price) / openPos.price) * 100;
        signals.push({
          date: curr.date,
          visibleIndex: vIdx,
          action: 'SELL',
          strength: 'KEY',
          tier: 'STOP_LOSS',
          title: '跌破停損出場',
          shortTag: '停損',
          reason: `收盤跌破結構停損線 ${openPos.stopPrice.toFixed(2)}`,
          price: curr.close,
          k: curr.k,
          d: curr.d,
          j: curr.j,
          stopPrice: openPos.stopPrice,
          riskReward: null,
          pairReturnPct: ret,
        });
        openPos = null;
        continue;
      }

      const upperWick = curr.high - Math.max(curr.open, curr.close);
      const body = Math.abs(curr.close - curr.open);
      const volClimax =
        curr.volMa5 > 0 &&
        curr.volume >= curr.volMa5 * 1.5 &&
        (curr.close < curr.open || upperWick > body * 1.5);
      if ((curr.close >= curr.rollingDragon * 0.97 || curr.k >= 75) && volClimax) {
        const ret = ((curr.close - openPos.price) / openPos.price) * 100;
        signals.push({
          date: curr.date,
          visibleIndex: vIdx,
          action: 'SELL',
          strength: 'KEY',
          tier: 'VOL_SELL',
          title: '高檔爆量避險賣',
          shortTag: '爆賣',
          reason: '高檔爆逾1.5倍均量收黑/長上影提前減碼',
          price: curr.close,
          k: curr.k,
          d: curr.d,
          j: curr.j,
          stopPrice: null,
          riskReward: null,
          pairReturnPct: ret,
        });
        openPos = null;
        continue;
      }

      const crossDown = prev.k >= prev.d && curr.k < curr.d;
      const passivatedHold = curr.k > 75 && curr.close >= curr.ma5;
      if (
        crossDown &&
        !passivatedHold &&
        (curr.close < curr.ma5 ||
          curr.high >= curr.rollingDragon * 0.985 ||
          curr.d - curr.k >= 2.0)
      ) {
        const atDragon = curr.high >= curr.rollingDragon * 0.985;
        const ret = ((curr.close - openPos.price) / openPos.price) * 100;
        signals.push({
          date: curr.date,
          visibleIndex: vIdx,
          action: 'SELL',
          strength: 'KEY',
          tier: atDragon ? 'RESONANCE' : 'ZONE_KD',
          title: atDragon ? '龍線死叉賣點' : '高檔死叉賣點',
          shortTag: atDragon ? '龍賣' : '高賣',
          reason: atDragon
            ? `觸及動態龍線(${curr.rollingDragon.toFixed(2)})死叉獲利`
            : 'KD死亡交叉且動能轉弱',
          price: curr.close,
          k: curr.k,
          d: curr.d,
          j: curr.j,
          stopPrice: null,
          riskReward: null,
          pairReturnPct: ret,
        });
        openPos = null;
        continue;
      }

      if (curr.k < curr.d && curr.close < curr.ma5 && curr.close > openPos.price * 1.01) {
        const ret = ((curr.close - openPos.price) / openPos.price) * 100;
        signals.push({
          date: curr.date,
          visibleIndex: vIdx,
          action: 'SELL',
          strength: 'KEY',
          tier: 'MA_BREAK',
          title: '高檔失守5日線賣',
          shortTag: '破線賣',
          reason: '鈍化結束跌破5日均線鎖住波段獲利',
          price: curr.close,
          k: curr.k,
          d: curr.d,
          j: curr.j,
          stopPrice: null,
          riskReward: null,
          pairReturnPct: ret,
        });
        openPos = null;
      }
    }
  }

  return {
    signals,
    openStopPrice: openPos ? openPos.stopPrice : null,
  };
}

export function computeClassicSignals(
  bars: EnrichedBar[],
  visibleBars: EnrichedBar[],
  visibleStartIdx: number,
  dragonTigerLevels: DragonTigerLevels | null
): KDSignal[] {
  if (visibleBars.length === 0 || !dragonTigerLevels) return [];
  const { staticDragon, staticTiger } = dragonTigerLevels;
  const tigerUpperBand = staticTiger * 1.015;
  const dragonLowerBand = staticDragon * 0.985;

  const rawSignals: KDSignal[] = [];
  let lastKeyBuyPrice: number | null = null;
  let lastAnyBuyPrice: number | null = null;

  for (let vIdx = 0; vIdx < visibleBars.length; vIdx++) {
    const globalIdx = visibleStartIdx + vIdx;
    if (globalIdx <= 0) continue;
    const prev = bars[globalIdx - 1];
    const curr = visibleBars[vIdx];

    const crossUp = prev.k <= prev.d && curr.k > curr.d;
    const crossDown = prev.k >= prev.d && curr.k < curr.d;

    if (crossUp) {
      const atTigerSupport =
        curr.low <= tigerUpperBand || curr.close <= tigerUpperBand;
      const atOrAboveDragon = curr.close >= dragonLowerBand;
      const lowKd = curr.k < 35 || prev.k < 35;
      const highKd = curr.k >= 70;

      let tier: SignalTier = 'NORMAL';
      let strength: 'KEY' | 'NORMAL' = 'NORMAL';
      let title = '區間金叉買點';
      let shortTag = '買';
      let reason = '龍虎區間內黃金交叉';

      if (atTigerSupport && curr.k < 60) {
        tier = 'RESONANCE';
        strength = 'KEY';
        title = '虎線金叉買點';
        shortTag = '虎買';
        reason = `回測虎線(${staticTiger.toFixed(2)})支撐共振`;
      } else if (lowKd && !atOrAboveDragon) {
        tier = 'ZONE_KD';
        strength = 'KEY';
        title = '低檔金叉買點';
        shortTag = '低買';
        reason = '低檔超賣區轉強且低於龍線';
      } else if (atOrAboveDragon || highKd) {
        tier = 'WARNING';
        strength = 'NORMAL';
        title = atOrAboveDragon ? '龍線上方金叉 (慎追)' : '高檔金叉 (慎追)';
        shortTag = '高叉';
        reason = atOrAboveDragon
          ? `逼近/高於龍線(${staticDragon.toFixed(2)})壓力區`
          : 'KD已偏高(>70)，留意追高風險';
      }

      lastAnyBuyPrice = curr.close;
      if (strength === 'KEY') {
        lastKeyBuyPrice = curr.close;
      }

      rawSignals.push({
        date: curr.date,
        visibleIndex: vIdx,
        action: 'BUY',
        strength,
        tier,
        title,
        shortTag,
        reason,
        price: curr.close,
        k: curr.k,
        d: curr.d,
        j: curr.j,
        stopPrice: null,
        riskReward: null,
        pairReturnPct: null,
      });
    } else if (crossDown) {
      const atDragonResistance =
        curr.high >= dragonLowerBand || curr.close >= dragonLowerBand;
      const atOrBelowTiger = curr.close <= tigerUpperBand;
      const highKd = curr.k > 70 || prev.k > 70;
      const lowKd = curr.k <= 35;

      let tier: SignalTier = 'NORMAL';
      let strength: 'KEY' | 'NORMAL' = 'NORMAL';
      let title = '區間死叉賣點';
      let shortTag = '賣';
      let reason = '龍虎區間內死亡交叉';

      if (atDragonResistance && curr.k > 45) {
        tier = 'RESONANCE';
        strength = 'KEY';
        title = '龍線死叉賣點';
        shortTag = '龍賣';
        reason = `觸及龍線(${staticDragon.toFixed(2)})壓力共振`;
      } else if (highKd && !atOrBelowTiger) {
        tier = 'ZONE_KD';
        strength = 'KEY';
        title = '高檔死叉賣點';
        shortTag = '高賣';
        reason = '高檔過熱區轉弱且高於虎線';
      } else if (atOrBelowTiger || lowKd) {
        tier = 'WARNING';
        strength = 'NORMAL';
        title = atOrBelowTiger ? '虎線低檔死叉 (惜售)' : '低檔死叉 (防殺低)';
        shortTag = '低叉';
        reason = atOrBelowTiger
          ? `已處虎線(${staticTiger.toFixed(2)})支撐附近，防殺在地板`
          : 'KD已低於35，留意跌深反彈';
      }

      const refBuyPrice =
        strength === 'KEY' ? lastKeyBuyPrice ?? lastAnyBuyPrice : lastAnyBuyPrice;
      const pairReturnPct =
        refBuyPrice && refBuyPrice > 0
          ? ((curr.close - refBuyPrice) / refBuyPrice) * 100
          : null;

      rawSignals.push({
        date: curr.date,
        visibleIndex: vIdx,
        action: 'SELL',
        strength,
        tier,
        title,
        shortTag,
        reason,
        price: curr.close,
        k: curr.k,
        d: curr.d,
        j: curr.j,
        stopPrice: null,
        riskReward: null,
        pairReturnPct,
      });
    }
  }

  return rawSignals;
}

export function evaluateHoldingSignals(
  holding: HoldingPosition,
  rawBars: KDBar[],
  interval: KDInterval,
  mode: 'PRO' | 'KEY',
  notifyDragonTigerProximity: boolean
): { summary: HoldingScanSummary; alerts: TriggeredAlert[] } | null {
  const enriched = enrichKdBars(rawBars, interval);
  if (enriched.length < 5) return null;

  const { startIdx, visibleBars } = getVisibleKdSlice(enriched, interval, '3M');
  if (visibleBars.length === 0) return null;

  const dtLevels = computeDragonTigerLevels(visibleBars);
  if (!dtLevels) return null;

  const proRes = computeProSignals(enriched, visibleBars, startIdx);
  const signals =
    mode === 'PRO'
      ? proRes.signals
      : computeClassicSignals(enriched, visibleBars, startIdx, dtLevels).filter(
          (s) => s.strength === 'KEY'
        );

  const latestBar = visibleBars[visibleBars.length - 1];
  const latestIdx = visibleBars.length - 1;
  const recentSignals = signals
    .filter((s) => s.visibleIndex >= Math.max(0, latestIdx - 4))
    .reverse();

  const latestSignal =
    recentSignals.find((s) => s.visibleIndex === latestIdx) ??
    recentSignals[0] ??
    null;
  const isLatestBarSignal =
    latestSignal !== null && latestSignal.visibleIndex === latestIdx;

  const alerts: TriggeredAlert[] = [];

  // Trigger alert if latest bar (or immediate previous bar within last 2 bars) has a fresh signal
  const freshSignals = signals.filter(
    (s) => s.visibleIndex >= Math.max(0, latestIdx - 1) && s.tier !== 'WARNING'
  );

  for (const sig of freshSignals) {
    const isStop = sig.tier === 'STOP_LOSS';
    alerts.push({
      id: `sig:${holding.market}:${holding.symbol}:${interval}:${mode}:${sig.date}:${sig.action}:${sig.shortTag}`,
      symbol: holding.symbol,
      name: holding.name,
      market: holding.market,
      category: 'KD_SIGNAL',
      action: isStop ? 'STOP' : sig.action,
      title: `${holding.symbol} ${holding.name} · ${sig.title}`,
      message: `${sig.date} 收盤 ${sig.price.toFixed(2)}｜K ${sig.k.toFixed(
        1
      )} D ${sig.d.toFixed(1)} J ${sig.j.toFixed(1)}｜${sig.reason}`,
      price: sig.price,
      signalDate: sig.date,
      createdAt: Date.now(),
      read: false,
      k: sig.k,
      d: sig.d,
      j: sig.j,
      dragonPrice: dtLevels.staticDragon,
      tigerPrice: dtLevels.staticTiger,
      stopPrice: sig.stopPrice,
    });
  }

  let proximityNote: string | null = null;
  if (latestBar.close >= dtLevels.staticDragon * 0.985) {
    proximityNote = `逼近龍線壓力區 (${dtLevels.staticDragon.toFixed(2)})`;
  } else if (latestBar.close <= dtLevels.staticTiger * 1.015) {
    proximityNote = `回測虎線支撐區 (${dtLevels.staticTiger.toFixed(2)})`;
  } else if (
    mode === 'PRO' &&
    proRes.openStopPrice &&
    latestBar.close <= proRes.openStopPrice * 1.015
  ) {
    proximityNote = `接近結構停損價 (${proRes.openStopPrice.toFixed(2)})`;
  }

  if (notifyDragonTigerProximity && freshSignals.length === 0 && proximityNote) {
    const zoneTag =
      latestBar.close >= dtLevels.staticDragon * 0.985
        ? 'DRAGON'
        : latestBar.close <= dtLevels.staticTiger * 1.015
          ? 'TIGER'
          : 'STOP_NEAR';
    alerts.push({
      id: `dt:${holding.market}:${holding.symbol}:${interval}:${latestBar.date}:${zoneTag}`,
      symbol: holding.symbol,
      name: holding.name,
      market: holding.market,
      category: 'DRAGON_TIGER',
      action: 'WATCH',
      title: `${holding.symbol} ${holding.name} · ${proximityNote}`,
      message: `${latestBar.date} 收盤 ${latestBar.close.toFixed(
        2
      )}｜K ${latestBar.k.toFixed(1)} D ${latestBar.d.toFixed(
        1
      )} J ${latestBar.j.toFixed(1)}｜龍 ${dtLevels.staticDragon.toFixed(
        2
      )} / 虎 ${dtLevels.staticTiger.toFixed(2)}`,
      price: latestBar.close,
      signalDate: latestBar.date,
      createdAt: Date.now(),
      read: false,
      k: latestBar.k,
      d: latestBar.d,
      j: latestBar.j,
      dragonPrice: dtLevels.staticDragon,
      tigerPrice: dtLevels.staticTiger,
      stopPrice: proRes.openStopPrice,
    });
  }

  return {
    summary: {
      symbol: holding.symbol,
      name: holding.name,
      market: holding.market,
      latestDate: latestBar.date,
      latestClose: latestBar.close,
      k: latestBar.k,
      d: latestBar.d,
      j: latestBar.j,
      dragonPrice: dtLevels.staticDragon,
      tigerPrice: dtLevels.staticTiger,
      openStopPrice: mode === 'PRO' ? proRes.openStopPrice : null,
      latestSignal,
      isLatestBarSignal,
      recentSignals,
      proximityNote,
    },
    alerts,
  };
}

export function evaluatePriceRules(
  rules: PriceAlertRule[],
  holdings: HoldingPosition[],
  marketPrices: Record<string, number>
): TriggeredAlert[] {
  const todayStr = new Date().toISOString().slice(0, 10);
  const triggered: TriggeredAlert[] = [];

  for (const rule of rules) {
    if (!rule.enabled || rule.targetPrice <= 0) continue;
    const key = `${rule.market}:${rule.symbol}`;
    const holding = holdings.find(
      (h) => h.symbol === rule.symbol && h.market === rule.market
    );
    const livePrice = marketPrices[key] ?? holding?.currentPrice ?? 0;
    if (livePrice <= 0) continue;

    const hit =
      rule.condition === 'ABOVE_PRICE'
        ? livePrice >= rule.targetPrice
        : livePrice <= rule.targetPrice;

    if (hit) {
      const condLabel = rule.condition === 'ABOVE_PRICE' ? '漲破' : '跌破';
      triggered.push({
        id: `price:${rule.id}:${todayStr}`,
        symbol: rule.symbol,
        name: rule.name || holding?.name || rule.symbol,
        market: rule.market,
        category: 'PRICE_TARGET',
        action: rule.condition === 'ABOVE_PRICE' ? 'SELL' : 'BUY',
        title: `${rule.symbol} 到價提醒：${condLabel} ${rule.targetPrice.toFixed(2)}`,
        message: `目前市價 ${livePrice.toFixed(2)} 已${condLabel}設定目標價 ${rule.targetPrice.toFixed(
          2
        )}`,
        price: livePrice,
        signalDate: todayStr,
        createdAt: Date.now(),
        read: false,
      });
    }
  }

  return triggered;
}

export async function dispatchSystemNotification(
  title: string,
  body: string,
  tag?: string
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(title, {
          body,
          tag,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
        });
        return true;
      }
    }
    new Notification(title, {
      body,
      tag,
      icon: '/pwa-192x192.png',
    });
    return true;
  } catch {
    return false;
  }
}
