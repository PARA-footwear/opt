import type { VolumeDiscountTier } from '../types';

export function getEffectivePrice(basePrice: number | undefined, _vipDiscount = 0): number | undefined {
  if (typeof basePrice !== 'number') return undefined;
  return basePrice;
}

export interface VolumeDiscountStatus {
  activeTier: VolumeDiscountTier | null;
  nextTier: VolumeDiscountTier | null;
  pairsToNext: number;
  discountPerPair: number;
  totalSavings: number;
  progressPercent: number;
}

export function calculateVolumeDiscount(
  _totalPairs: number,
  _tiers: VolumeDiscountTier[] | undefined
): VolumeDiscountStatus {
  return {
    activeTier: null,
    nextTier: null,
    pairsToNext: 0,
    discountPerPair: 0,
    totalSavings: 0,
    progressPercent: 0,
  };
}

export interface MarkupConfig {
  markupRegular: number;
  markupWinter: number;
  roundMarkupPrice: boolean;
}

export interface WholesaleCalculation {
  price: number;
  added: number;
  isWinter: boolean;
  reasonLabel: string;
}

export function isWinterSeason(season?: string): boolean {
  const s = (season || '').trim().toLowerCase();
  return s === 'зима' || s.includes('зим');
}

export function roundUpToHalfDollar(value: number): number {
  const clean = Math.round(Math.max(0, value) * 100) / 100;
  return Math.ceil(clean * 2) / 2;
}

export function computeWholesaleFromCost(
  costPrice: number,
  season: string | undefined,
  config: MarkupConfig
): WholesaleCalculation {
  const isWinter = isWinterSeason(season);
  const added = isWinter ? config.markupWinter : config.markupRegular;
  const raw = Math.max(0, costPrice + added);
  const price = config.roundMarkupPrice
    ? roundUpToHalfDollar(raw)
    : Number(raw.toFixed(2));
  const seasonLabel = isWinter ? 'Зима' : season?.trim() || 'Базова';
  return {
    price,
    added,
    isWinter,
    reasonLabel: `+$${added} (${seasonLabel})`,
  };
}
