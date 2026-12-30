import * as XLSX from 'xlsx';

export interface RashodEntry {
  model: string;
  key: string;
  costPrice: number;
  season: 'Літо' | 'Весна-Осінь' | 'Зима';
  sheetName: string;
  zeroLeatherWarning: boolean;
}

const SKIP_LABELS = new Set([
  '$',
  '€',
  'кожа',
  'кожа 1',
  'кожа 2',
  'кожа 3',
  'кожа 4',
  'кп',
  'кп лицо',
  'кплицо',
  'кп+лицо',
  'кп сетка',
  'кп eva',
  'мех',
  'мех 1',
  'мех 2',
  'фурн',
  'фурн.',
  'фур-ра',
  'подош',
  'подош.',
  'доклад',
  'зп',
  'стелька',
  'змейка',
  'байка',
  'сетка',
  'латекс',
  'кордура',
  'goretex',
  'gortex',
]);

export function normalizeModelKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
}

function detectSheetSeason(sheetName: string): 'Літо' | 'Весна-Осінь' | 'Зима' | null {
  const s = sheetName.trim().toLowerCase();
  if (s.includes('зим')) return 'Зима';
  if (s.includes('лет') || s.includes('літ')) return 'Літо';
  if (s.includes('осен') || s.includes('осін') || s.includes('весн') || s.includes('демі') || s.includes('деми')) {
    return 'Весна-Осінь';
  }
  return null;
}

function isMaterialRowLabel(text: string): boolean {
  const low = text.trim().toLowerCase();
  if (!low) return true;
  if (SKIP_LABELS.has(low)) return true;
  if (
    low.startsWith('кожа') ||
    low.startsWith('кп') ||
    low.startsWith('мех') ||
    low.startsWith('фурн') ||
    low.startsWith('подош') ||
    low.startsWith('доклад') ||
    low.startsWith('стельк') ||
    low.startsWith('змейк')
  ) {
    return true;
  }
  return false;
}

function cellNumeric(cell: XLSX.CellObject | undefined): number | null {
  if (!cell) return null;
  if (cell.t === 'e') return null; // Excel error like #DIV/0!
  if (typeof cell.v === 'number' && isFinite(cell.v)) return cell.v;
  if (typeof cell.v === 'string') {
    const cleaned = cell.v.trim().replace(',', '.');
    if (!cleaned) return null;
    const n = Number(cleaned);
    return isFinite(n) ? n : null;
  }
  return null;
}

function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  return String(cell.v).trim();
}

/**
 * Parses the production "Расход.xlsx" workbook.
 * Reads seasonal sheets ("Лето", "Осень Весна", "Зима") where each model card
 * occupies 5 columns (col = 0, 5, 10, ...): model name at (r, col), total cost at (r, col + 3),
 * followed by material rows starting with "Кожа 1" at (r + 1, col).
 */
export function parseRashodWorkbook(buffer: ArrayBuffer): {
  entries: RashodEntry[];
  sheetsParsed: string[];
  rateUsd?: number;
} {
  const wb = XLSX.read(buffer, { type: 'array' });
  const entries: RashodEntry[] = [];
  const sheetsParsed: string[] = [];

  // Optional: read USD rate from "Курс" sheet if present
  let rateUsd: number | undefined;
  const rateSheet = wb.Sheets['Курс'];
  if (rateSheet) {
    const b1 = cellNumeric(rateSheet['B1']);
    if (b1 && b1 > 10) rateUsd = b1;
  }

  for (const sheetName of wb.SheetNames) {
    const season = detectSheetSeason(sheetName);
    if (!season) continue;

    const sheet = wb.Sheets[sheetName];
    if (!sheet || !sheet['!ref']) continue;
    sheetsParsed.push(sheetName);

    const range = XLSX.utils.decode_range(sheet['!ref']);

    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = 0; c <= range.e.c; c += 5) {
        const nameCell = sheet[XLSX.utils.encode_cell({ r, c })];
        const rawName = cellText(nameCell);
        if (!rawName || isMaterialRowLabel(rawName)) continue;

        // Model header rows have empty cells at c+1 and c+2, and total cost at c+3
        const mid1 = cellText(sheet[XLSX.utils.encode_cell({ r, c: c + 1 })]);
        const mid2 = cellText(sheet[XLSX.utils.encode_cell({ r, c: c + 2 })]);
        if (mid1 || mid2) continue;

        const totalCell = sheet[XLSX.utils.encode_cell({ r, c: c + 3 })];
        const cost = cellNumeric(totalCell);
        if (cost === null || cost <= 0) continue;

        // Verify next row looks like a cost breakdown ("Кожа 1" or similar)
        const nextRowLabel = cellText(sheet[XLSX.utils.encode_cell({ r: r + 1, c })]).toLowerCase();
        if (!nextRowLabel || !isMaterialRowLabel(nextRowLabel)) continue;

        // Check if "Кожа 1" has consumption > 0 but price == 0 (missing leather price in Excel)
        let zeroLeatherWarning = false;
        if (nextRowLabel.startsWith('кожа')) {
          const qty = cellNumeric(sheet[XLSX.utils.encode_cell({ r: r + 1, c: c + 1 })]);
          const unitPrice = cellNumeric(sheet[XLSX.utils.encode_cell({ r: r + 1, c: c + 2 })]);
          const lineTotal = cellNumeric(sheet[XLSX.utils.encode_cell({ r: r + 1, c: c + 3 })]);
          if (qty && qty > 0 && ((unitPrice !== null && unitPrice === 0) || lineTotal === 0)) {
            zeroLeatherWarning = true;
          }
        }

        entries.push({
          model: rawName,
          key: normalizeModelKey(rawName),
          costPrice: Number(cost.toFixed(2)),
          season,
          sheetName,
          zeroLeatherWarning,
        });
      }
    }
  }

  return { entries, sheetsParsed, rateUsd };
}
