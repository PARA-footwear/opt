export interface ShoeLastPreset {
  id: string;
  name: string;
  modelsHint?: string;
  sizes: string[];
  /** Insole length in cm per size (recommended foot length = insole - 0.5 cm) */
  insoleCm: Record<string, number>;
}

export const SHOE_LAST_PRESETS: ShoeLastPreset[] = [
  {
    id: 'Taimer',
    name: 'Taimer',
    modelsHint: 'Кеди: 310, 319, 312, 3391',
    sizes: ['40', '41', '42', '43', '44', '45', '46'],
    insoleCm: {
      '40': 26.5,
      '41': 27,
      '42': 28,
      '43': 28.5,
      '44': 29,
      '45': 30,
      '46': 30.5,
    },
  },
  {
    id: 'Grin',
    name: 'Grin',
    modelsHint: 'P3, P4',
    sizes: ['40', '41', '42', '43', '44', '45'],
    insoleCm: {
      '40': 26.5,
      '41': 27,
      '42': 27.5,
      '43': 28.5,
      '44': 29,
      '45': 29.5,
    },
  },
  {
    id: 'Missouri',
    name: 'Missouri',
    modelsHint: '363, 390',
    sizes: ['40', '41', '42', '43', '44', '45'],
    insoleCm: {
      '40': 26.5,
      '41': 27.5,
      '42': 28,
      '43': 28.5,
      '44': 29,
      '45': 30,
    },
  },
  {
    id: 'Jared',
    name: 'Jared',
    modelsHint: 'K1',
    sizes: ['40', '41', '42', '43', '44', '45'],
    insoleCm: {
      '40': 27.5,
      '41': 28,
      '42': 29,
      '43': 29.5,
      '44': 30,
      '45': 31,
    },
  },
  {
    id: 'Noter',
    name: 'Noter',
    sizes: ['40', '41', '42', '43', '44', '45'],
    insoleCm: {
      '40': 26.5,
      '41': 27,
      '42': 28,
      '43': 28.5,
      '44': 29,
      '45': 30,
    },
  },
  {
    id: 'Магнат',
    name: 'Магнат',
    sizes: ['40', '41', '42', '43', '44', '45'],
    insoleCm: {
      '40': 26.5,
      '41': 27.5,
      '42': 28,
      '43': 28.5,
      '44': 29.5,
      '45': 30,
    },
  },
  {
    id: 'Rich',
    name: 'Rich',
    modelsHint: 'K16',
    sizes: ['40', '41', '42', '43', '44', '45'],
    insoleCm: {
      '40': 27,
      '41': 27.5,
      '42': 28,
      '43': 29,
      '44': 29.5,
      '45': 30,
    },
  },
  {
    id: 'Fox',
    name: 'Fox',
    sizes: ['39', '40', '41', '42', '43', '44', '45'],
    insoleCm: {
      '39': 25.5,
      '40': 26,
      '41': 26.5,
      '42': 27.5,
      '43': 28,
      '44': 29,
      '45': 29.5,
    },
  },
  {
    id: 'Newmus',
    name: 'Newmus',
    sizes: ['40', '41', '42', '43', '44', '45'],
    insoleCm: {
      '40': 26.5,
      '41': 27,
      '42': 28,
      '43': 28.5,
      '44': 29.5,
      '45': 30,
    },
  },
];

export function formatCmNumber(cm: number): string {
  return `${String(cm).replace('.', ',')} см`;
}

export function lastPresetToSizeChart(preset: ShoeLastPreset): Record<string, string> {
  const chart: Record<string, string> = {};
  for (const sz of preset.sizes) {
    const val = preset.insoleCm[sz];
    if (typeof val === 'number') {
      chart[sz] = formatCmNumber(val);
    }
  }
  return chart;
}

export function findLastPreset(idOrName: string | undefined): ShoeLastPreset | undefined {
  if (!idOrName) return undefined;
  return SHOE_LAST_PRESETS.find((p) => p.id === idOrName || p.name === idOrName);
}

/**
 * Computes recommended foot length (insole - 0.5 cm) from a stored insole string like "26,5 см".
 */
export function getRecommendedFootCm(insoleStr: string | undefined): string | null {
  if (!insoleStr) return null;
  const match = String(insoleStr).replace(',', '.').match(/\d+(?:\.\d+)?/);
  if (!match) return null;
  const num = Number(match[0]);
  if (isNaN(num) || num <= 10) return null;
  const foot = Number((num - 0.5).toFixed(1));
  return `${String(foot).replace('.', ',')} см`;
}
