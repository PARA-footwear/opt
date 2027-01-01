export interface SizePreset {
  map: Record<string, number>;
  total: number;
  tooltip: string;
}

export interface ProductSizePresets {
  rostovka: SizePreset;
  popular: SizePreset | null;
  oneEach: SizePreset;
}

const MENS_DOUBLE_SIZES = new Set(['42', '43']);
const MENS_POPULAR_SIZES = new Set(['41', '42', '43', '44']);

/**
 * Dynamically builds wholesale quantity presets from a product's available sizes.
 * - For men's ranges containing 42/43: 42 & 43 get +2; popular ("Ходові") targets 41–44.
 * - Fallback for non-men's ranges: central 1–2 sizes get +2; popular drops first & last.
 * - oneEach: +1 to every available size.
 */
export function getSizePresets(sizes: string[]): ProductSizePresets {
  const sorted = [...sizes].sort((a, b) => Number(a) - Number(b));
  const len = sorted.length;

  const hasMensCore = sorted.some((sz) => MENS_DOUBLE_SIZES.has(sz));
  const doubleSizes = new Set<string>();

  if (hasMensCore) {
    sorted.forEach((sz) => {
      if (MENS_DOUBLE_SIZES.has(sz)) doubleSizes.add(sz);
    });
  } else if (len >= 3) {
    if (len % 2 === 0) {
      doubleSizes.add(sorted[len / 2 - 1]);
      doubleSizes.add(sorted[len / 2]);
    } else {
      doubleSizes.add(sorted[Math.floor(len / 2)]);
    }
  }

  const formatTooltip = (entries: [string, number][]) =>
    entries.map(([sz, qty]) => `${sz}:${qty}`).join(', ');

  const rostovkaEntries: [string, number][] = sorted.map((sz) => [
    sz,
    doubleSizes.has(sz) ? 2 : 1,
  ]);
  const rostovkaTotal = rostovkaEntries.reduce((sum, [, q]) => sum + q, 0);

  let popularSizes: string[] = [];
  if (len >= 4) {
    const mensPopular = hasMensCore
      ? sorted.filter((sz) => MENS_POPULAR_SIZES.has(sz))
      : [];
    popularSizes =
      mensPopular.length >= 2 && mensPopular.length < len
        ? mensPopular
        : sorted.slice(1, -1);
  }

  const popularEntries: [string, number][] = popularSizes.map((sz) => [
    sz,
    doubleSizes.has(sz) ? 2 : 1,
  ]);
  const popularTotal = popularEntries.reduce((sum, [, q]) => sum + q, 0);

  const oneEachEntries: [string, number][] = sorted.map((sz) => [sz, 1]);

  return {
    rostovka: {
      map: Object.fromEntries(rostovkaEntries),
      total: rostovkaTotal,
      tooltip: formatTooltip(rostovkaEntries),
    },
    popular:
      popularEntries.length > 0
        ? {
            map: Object.fromEntries(popularEntries),
            total: popularTotal,
            tooltip: formatTooltip(popularEntries),
          }
        : null,
    oneEach: {
      map: Object.fromEntries(oneEachEntries),
      total: len,
      tooltip: formatTooltip(oneEachEntries),
    },
  };
}
