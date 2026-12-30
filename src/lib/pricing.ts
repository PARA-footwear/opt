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

export function formatUSD(amount: number): string {
  if (!Number.isFinite(amount)) return '0';
  const rounded = Math.round(amount * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function isWinterSeason(season?: string): boolean {
  const s = (season || '').trim().toLowerCase();
  return s === 'зима' || s.includes('зим') || s.includes('winter');
}

export function roundUpToHalfDollar(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const cents = Math.round(value * 100);
  return Math.ceil(cents / 50) / 2;
}

export function computeWholesaleFromCost(
  costPrice: number,
  season: string | undefined,
  config: MarkupConfig
): WholesaleCalculation {
  const isWinter = isWinterSeason(season);
  if (!Number.isFinite(costPrice) || costPrice <= 0) {
    return {
      price: 0,
      added: 0,
      isWinter,
      reasonLabel: 'Без собівартості',
    };
  }
  const rawAdded = isWinter ? config.markupWinter : config.markupRegular;
  const added = Number.isFinite(rawAdded) ? Math.max(0, rawAdded) : 0;
  const raw = Math.max(0, costPrice + added);
  const price = config.roundMarkupPrice
    ? roundUpToHalfDollar(raw)
    : Math.round(raw * 100) / 100;
  const seasonLabel = isWinter ? 'Зима' : season?.trim() || 'Базова';
  return {
    price,
    added,
    isWinter,
    reasonLabel: `+$${added} (${seasonLabel})`,
  };
}
