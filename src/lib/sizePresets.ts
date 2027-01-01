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

/**
 * Dynamically builds wholesale quantity presets from a product's available sizes.
 * - rostovka: outer & intermediate sizes +1, central 1–2 sizes +2.
 * - popular: drops first & last size (only when >= 4 sizes), central 1–2 sizes +2, rest +1.
 * - oneEach: +1 to every available size.
 */
export function getSizePresets(sizes: string[]): ProductSizePresets {
  const sorted = [...sizes].sort((a, b) => Number(a) - Number(b));
  const len = sorted.length;

  const midIndices = new Set<number>();
  if (len >= 3) {
    if (len % 2 === 0) {
      midIndices.add(len / 2 - 1);
      midIndices.add(len / 2);
    } else {
      midIndices.add(Math.floor(len / 2));
    }
  }

  const formatTooltip = (entries: [string, number][]) =>
    entries.map(([sz, qty]) => `${sz}:${qty}`).join(', ');

  const rostovkaEntries: [string, number][] = sorted.map((sz, idx) => [
    sz,
    midIndices.has(idx) ? 2 : 1,
  ]);
  const rostovkaTotal = rostovkaEntries.reduce((sum, [, q]) => sum + q, 0);

  const popularEntries: [string, number][] =
    len >= 4
      ? sorted
          .slice(1, -1)
          .map((sz, i) => [sz, midIndices.has(i + 1) ? 2 : 1] as [string, number])
      : [];
  const popularTotal = popularEntries.reduce((sum, [, q]) => sum + q, 0);

  const oneEachEntries: [string, number][] = sorted.map((sz) => [sz, 1]);

  return {
    rostovka: {
      map: Object.fromEntries(rostovkaEntries),
      total: rostovkaTotal,
      tooltip: formatTooltip(rostovkaEntries),
    },
    popular:
      len >= 4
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
