import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Ukrainian pluralization helper:
 * pluralUk(1, ['пара', 'пари', 'пар']) -> 'пара'
 * pluralUk(2, ['пара', 'пари', 'пар']) -> 'пари'
 * pluralUk(5, ['пара', 'пари', 'пар']) -> 'пар'
 * pluralUk(21, ['пара', 'пари', 'пар']) -> 'пара'
 */
export function pluralUk(n: number, forms: [string, string, string]): string {
  const abs = Math.abs(Math.floor(n));
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 14) return forms[2];
  const mod10 = abs % 10;
  if (mod10 === 1) return forms[0];
  if (mod10 >= 2 && mod10 <= 4) return forms[1];
  return forms[2];
}
