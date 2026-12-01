/**
 * The clock every daily game runs on.
 *
 * A daily is one board per day for everyone, so "today" has to mean one thing:
 * it resets at midnight Eastern, the way the sports day does everywhere else on
 * the site, rather than at each viewer's own midnight. Everything a game needs
 * to agree on — which date a board belongs to, what number it carries, how a
 * streak walks backwards — is here so two games cannot drift apart on it.
 */

/** The reset. A board changes when the Eastern date does, and not before. */
export const RESET_TIMEZONE = 'America/New_York';

/** `2026-11-09` for the current Eastern date. */
export function puzzleDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: RESET_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${read('year')}-${read('month')}-${read('day')}`;
}

/**
 * Puzzle 1 is the game's epoch day; every day after is one higher.
 *
 * The epoch is per game rather than shared, because a game's first board should
 * be its #1 even if it shipped a year after its neighbour. Two games sharing a
 * count would make one of them look like it had been running before it existed.
 */
export function puzzleNumber(date: string, epoch: number): number {
  const [year, month, day] = date.split('-').map(Number);
  return Math.floor((Date.UTC(year, month - 1, day) - epoch) / 86_400_000) + 1;
}

/** `2026-11-09` ± n days, as a `YYYY-MM-DD` string. */
export function shiftDate(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * Deterministic 32-bit hash, so a date always draws the same board.
 *
 * FNV-1a: small, no dependency, and well spread for the short strings it is fed.
 * It is not a security primitive and is not used as one — the board is published
 * and frozen before anyone can read it, so guessing the seed gains nothing.
 */
export function seedOf(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/**
 * Fold diacritics and case so `Doncic` finds `Dončić`, matching what the global
 * search does with the same names.
 */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Rank a name against a folded query: exact > prefix > word-prefix (so `ball`
 * finds `LaMelo Ball`) > substring. Lower is better; null means no match.
 */
export function rankOf(name: string, needle: string): number | null {
  const folded = fold(name);
  if (folded === needle) return 0;
  if (folded.startsWith(needle)) return 1;
  if (folded.split(/\s+/).some((word) => word.startsWith(needle))) return 2;
  if (folded.includes(needle)) return 3;
  return null;
}
