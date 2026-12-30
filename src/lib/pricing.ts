import type { VolumeDiscountTier } from '../types';

export function getEffectivePrice(basePrice: number | undefined, vipDiscount = 0): number | undefined {
  if (typeof basePrice !== 'number') return undefined;
  if (basePrice <= 0) return 0;
  if (!vipDiscount || vipDiscount <= 0) return basePrice;
  return Math.max(1, Number((basePrice - vipDiscount).toFixed(2)));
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
  totalPairs: number,
  tiers: VolumeDiscountTier[] | undefined
): VolumeDiscountStatus {
  const sorted = [...(tiers || [])]
    .filter((t) => t.minPairs > 0 && t.discountPerPair > 0)
    .sort((a, b) => a.minPairs - b.minPairs);

  if (sorted.length === 0) {
    return {
      activeTier: null,
      nextTier: null,
      pairsToNext: 0,
      discountPerPair: 0,
      totalSavings: 0,
      progressPercent: 0,
    };
  }

  let activeTier: VolumeDiscountTier | null = null;
  let nextTier: VolumeDiscountTier | null = null;

  for (const tier of sorted) {
    if (totalPairs >= tier.minPairs) {
      activeTier = tier;
    } else if (!nextTier) {
      nextTier = tier;
    }
  }

  const discountPerPair = activeTier ? activeTier.discountPerPair : 0;
  const totalSavings = Number((discountPerPair * totalPairs).toFixed(2));
  const pairsToNext = nextTier ? Math.max(0, nextTier.minPairs - totalPairs) : 0;
  const progressPercent = nextTier
    ? Math.min(100, Math.round((totalPairs / nextTier.minPairs) * 100))
    : 100;

  return {
    activeTier,
    nextTier,
    pairsToNext,
    discountPerPair,
    totalSavings,
    progressPercent,
  };
}
