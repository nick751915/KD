import type { ColorConvention } from '../types/stock';

export function getPnlStyle(value: number, convention: ColorConvention) {
  const isGain = value > 0.0001;
  const isLoss = value < -0.0001;

  if (!isGain && !isLoss) {
    return {
      text: 'text-slate-500 dark:text-slate-400',
      bgSoft: 'bg-slate-100 dark:bg-slate-800',
      bar: 'bg-slate-400 dark:bg-slate-600',
      stroke: '#64748B',
      fill: '#64748B',
      directionLabel: '持平',
    };
  }

  const useRedForGain = convention === 'TW';
  const isRed = (isGain && useRedForGain) || (isLoss && !useRedForGain);

  if (isRed) {
    return {
      text: 'text-rose-600 dark:text-rose-400',
      bgSoft: 'bg-rose-50 dark:bg-rose-950/40',
      bar: 'bg-rose-600 dark:bg-rose-500',
      stroke: '#E11D48',
      fill: '#E11D48',
      directionLabel: isGain ? '獲利' : '虧損',
    };
  }

  return {
    text: 'text-emerald-600 dark:text-emerald-400',
    bgSoft: 'bg-emerald-50 dark:bg-emerald-950/40',
    bar: 'bg-emerald-600 dark:bg-emerald-500',
    stroke: '#059669',
    fill: '#059669',
    directionLabel: isGain ? '獲利' : '虧損',
  };
}
