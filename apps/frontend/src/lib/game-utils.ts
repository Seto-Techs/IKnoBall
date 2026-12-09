import { format } from 'date-fns';
import type { Game, TeamWithLeaders } from './api';

/**
 * Shared helpers for game-facing pages (Predictions, Game Detail, Profile).
 * Mirrors the resolution logic used by the dashboard carousels so that
 * tricodes (e.g. BKN) map to the teams list consistently across pages.
 */

const ABBR_MAP: Record<string, string> = { BKN: 'BRK' };

export function canonicalAbbr(tricode: string | null | undefined): string {
  if (!tricode) return '';
  return ABBR_MAP[tricode] ?? tricode;
}

export type GameStatus = 'final' | 'live' | 'scheduled';

export function getGameStatus(g: Game): GameStatus {
  const s = (g.status ?? '').toLowerCase();
  if (s.includes('final')) return 'final';
  if (
    s.includes('live') ||
    s.includes('in progress') ||
    s.includes('halftime') ||
    s.includes('q1') ||
    s.includes('q2') ||
    s.includes('q3') ||
    s.includes('q4') ||
    s.includes('ot')
  ) {
    return 'live';
  }
  if (/q[1-4]|ot|half/i.test(s)) return 'live';
  return 'scheduled';
}

export function buildTeamLookup(teams: TeamWithLeaders[] | null | undefined): {
  byAbbr: Map<string, TeamWithLeaders>;
  byKey: Map<string, TeamWithLeaders>;
} {
  const byAbbr = new Map<string, TeamWithLeaders>();
  const byKey = new Map<string, TeamWithLeaders>();
  for (const t of teams ?? []) {
    byAbbr.set(t.abbreviation, t);
    byKey.set(canonicalAbbr(t.abbreviation), t);
    byKey.set(t.fullName, t);
    byKey.set(t.teamName, t);
    byKey.set(t.city, t);
  }
  return { byAbbr, byKey };
}

export function resolveGameTeams(
  g: Game,
  lookup: ReturnType<typeof buildTeamLookup>,
): { away: TeamWithLeaders | null; home: TeamWithLeaders | null } {
  const awayKey = canonicalAbbr(g.awayTricode) || g.awayTeam;
  const homeKey = canonicalAbbr(g.homeTricode) || g.homeTeam;
  return {
    away: lookup.byKey.get(awayKey) ?? null,
    home: lookup.byKey.get(homeKey) ?? null,
  };
}

/**
 * The identity a team summary renders. A `teams` row fills every field; a side
 * that only exists on the schedule carries the name and code the schedule gives
 * it and nothing else.
 */
export interface TeamIdentity {
  abbreviation: string;
  teamName: string;
  fullName: string;
  conference: string | null;
  division: string | null;
  logoUrl: string | null;
  arena: string | null;
  headCoach: string | null;
  primaryColor: string | null;
}

/**
 * Identity for a side that has no `teams` row, so a game against an opponent we
 * do not track (preseason tours and exhibition sides) still gets a team summary
 * instead of an empty column. Null when the schedule has no name for the side
 * either, which is a game whose participants are still to be decided.
 */
export function scheduleTeamIdentity(g: Game, side: 'home' | 'away'): TeamIdentity | null {
  const tricode = (side === 'home' ? g.homeTricode : g.awayTricode) ?? '';
  const name = (side === 'home' ? g.homeTeam : g.awayTeam).trim();
  if (!name) return null;
  return {
    abbreviation: tricode || name.slice(0, 3).toUpperCase(),
    teamName: name,
    fullName: name,
    conference: null,
    division: null,
    logoUrl: null,
    arena: null,
    headCoach: null,
    primaryColor: null,
  };
}

export interface SeasonBadge {
  label: string;
  detail?: string;
  variant: 'preseason' | 'playoffs' | 'allstar' | 'cup' | 'regular';
}

/**
 * The series text is not only for playoff series. The schedule also uses it for
 * tournament and neutral-site context — "Neutral Site" on an NBA Cup final or a
 * Mexico City game, "Paris" on the Paris game — so anything non-empty cannot be
 * read as "Playoffs". A real series says who leads, is tied, won, was eliminated
 * or clinched.
 */
function isSeriesText(series: string): boolean {
  return /\b(leads|tied|wins|won|eliminated|clinch(?:ed|es)?)\b/i.test(series);
}

export function getSeasonBadge(g: Game): SeasonBadge {
  const label = (g.gameLabel ?? '').trim();
  const series = (g.seriesText ?? '').trim();
  const sub = (g.gameSubLabel ?? '').trim();
  const lower = label.toLowerCase();
  // The feed's label carries the sponsor ("Emirates NBA Cup"); the badge just
  // names the competition, and the sublabel says which round it is.
  if (lower.includes('nba cup'))
    return { label: 'NBA Cup', detail: sub || undefined, variant: 'cup' };
  if (label === 'Preseason') return { label: 'Preseason', variant: 'preseason' };
  if (label === 'All-Star' || label === 'All-Star Championship')
    return { label: 'All-Star', variant: 'allstar' };
  if (isSeriesText(series) || lower.includes('playoff'))
    return { label: 'Playoffs', detail: series || sub, variant: 'playoffs' };
  if (label) return { label, variant: 'regular' };
  return { label: 'Regular Season', variant: 'regular' };
}

/**
 * The season label (`2026-27`) a date belongs to. The season runs October to
 * June, so anything from July onward opens the season named after its own year.
 */
export function seasonLabelFor(date: Date): string {
  const year = date.getUTCFullYear();
  const first = date.getUTCMonth() >= 6 ? year : year - 1;
  return `${first}-${String((first + 1) % 100).padStart(2, '0')}`;
}

export function formatTimeET(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      timeZone: 'America/New_York',
    });
  } catch {
    return '';
  }
}

export function formatGameDate(value: string, pattern: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return format(date, pattern);
}

/**
 * A game's calendar date in US/Eastern, matching the schedule day it is filed
 * under and the ET tip-off shown next to it. Formatting in the viewer's zone
 * moves a 10pm ET tip to the next day for anyone east of the Atlantic, so the
 * detail page would name a different day than the slate that opened it.
 */
export function formatGameDateET(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: ET_TIME_ZONE,
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

/**
 * Formats a date-only string (YYYY-MM-DD). `new Date('2026-01-21')` parses as UTC
 * midnight, which renders as the previous day in negative-offset timezones, so
 * build the date from its parts instead.
 */
export function formatDateOnly(value: string, pattern: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return formatGameDate(value, pattern);
  return format(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), pattern);
}

/** Relative luminance of a hex color (#RRGGBB) — used to pick readable text. */
export function hexLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function sortGamesChronologically(games: Game[]): Game[] {
  return [...games].sort(
    (a, b) => new Date(a.gameDateTime).getTime() - new Date(b.gameDateTime).getTime(),
  );
}

/*
 * NBA schedule days are US/Eastern, not UTC and not the viewer's zone. A game
 * tipping 7:00 PM ET belongs to that ET date for everyone, so every date key on
 * a game-facing page is derived in ET. Deriving them from `toISOString()` puts a
 * UTC+7 viewer on the previous day before 07:00 local.
 */

const ET_TIME_ZONE = 'America/New_York';

/** The US/Eastern calendar date of `date`, as `YYYY-MM-DD`. */
export function etDateKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: ET_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/**
 * `days` after the ET date of `from`, as `YYYY-MM-DD`. Anchored at 12:00 UTC so
 * adding days can never roll across a DST boundary.
 */
export function shiftEtDate(days: number, from: Date = new Date()): string {
  const anchor = new Date(`${etDateKey(from)}T12:00:00.000Z`);
  anchor.setUTCDate(anchor.getUTCDate() + days);
  return anchor.toISOString().slice(0, 10);
}

/** The ET date key a game is listed under, preferring the schedule's own date. */
export function gameDateKey(game: Game): string | null {
  if (game.gameDate) return game.gameDate.slice(0, 10);
  if (!game.gameDateTime) return null;
  return etDateKey(new Date(game.gameDateTime));
}
