import { AVAILABLE_SIZES } from '../types';

export function sortSizes(sizes: string[]): string[] {
  return [...sizes].sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return a.localeCompare(b, 'uk', { numeric: true });
  });
}

/**
 * Parses user-entered custom sizes:
 * - Single size: "38", "47"
 * - Range: "32-37", "32–37" -> ["32","33","34","35","36","37"]
 * - List: "36, 37, 38" or "36 37 38"
 */
export function parseCustomSizeInput(raw: string): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];

  const result = new Set<string>();
  const tokens = cleaned.split(/[,;\s]+/).filter(Boolean);

  for (const token of tokens) {
    const rangeMatch = token.match(/^(\d{2})[-–—](\d{2})$/);
    if (rangeMatch) {
      const start = Number(rangeMatch[1]);
      const end = Number(rangeMatch[2]);
      const min = Math.min(start, end);
      const max = Math.max(start, end);
      if (min >= 15 && max <= 60 && max - min <= 30) {
        for (let s = min; s <= max; s++) {
          result.add(String(s));
        }
        continue;
      }
    }

    const singleNum = token.match(/^(\d{2}(?:\.5)?)$/);
    if (singleNum) {
      const val = Number(singleNum[1]);
      if (val >= 15 && val <= 60) {
        result.add(singleNum[1]);
      }
      continue;
    }

    if (token.length <= 10) {
      result.add(token);
    }
  }

  return sortSizes(Array.from(result));
}

/**
 * Returns standard 39–46 buttons plus any custom sizes already present on the item, sorted.
 */
export function getEditableSizes(currentSizes: string[] = []): string[] {
  return sortSizes(Array.from(new Set([...AVAILABLE_SIZES, ...currentSizes])));
}
