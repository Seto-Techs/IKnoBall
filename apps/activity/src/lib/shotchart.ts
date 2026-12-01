import type { ShotZoneId } from '@iknoball/shot-zones';
import { apiGet, apiPost } from './api';

/**
 * Shot Chart's API surface, ported from the site.
 *
 * The board arrives as twelve tallies and the league baseline that colours them
 * — never a player, never a raw stat. Only the guess is a mutation, and the
 * server decides whether it was right and how far the ladder advanced, so the
 * response replaces whatever the client believed.
 *
 * The ladder's text is formatted on the server and arrives as `value`, which is
 * why this module has no banding logic to get wrong. A rung the server withheld
 * is simply absent from `reveals`.
 */

/** A player the board can name. `externalId` is the NBA person id, for the CDN. */
export type ChartPlayer = {
  id: string;
  externalId: string;
  name: string;
};

/** One zone's tally, as the chart draws it. */
export type BoardZone = {
  id: ShotZoneId;
  fga: number;
  fgm: number;
  fgPct: number | null;
};

/** The clue: a season of shooting, with nothing attached that names the shooter. */
export type ShotChartBoard = {
  season: string;
  totalFga: number;
  totalFgm: number;
  zones: BoardZone[];
  /** League FG% per zone over the same season — the baseline the colour means. */
  leagueFgPct: Record<string, number | null>;
};

/**
 * The rungs, as the server labels them.
 *
 * `shooting` is served with the board rather than earned — the chart's tallies
 * already sum to it — so it leads the list but costs no guess.
 */
export type RevealRung = 'shooting' | 'position' | 'ppg' | 'rpg' | 'apg' | 'team';

export type ShotChartReveal = {
  kind: RevealRung;
  label: string;
  /** Already formatted: `46.2% · 36.8%`, `4–6`, `6'2"`. */
  value: string;
};

/**
 * A guess already spent.
 *
 * The API names the player `playerId` here rather than `id`, unlike a search
 * result, so the two shapes are kept apart instead of pretending to share one.
 */
export type ShotChartGuessRow = {
  playerId: string;
  externalId: string;
  name: string;
  correct: boolean;
};

/** The club the answer shot that season for, and the colour the card paints itself. */
export type AnswerTeam = {
  abbr: string;
  name: string;
  color: string | null;
};

/**
 * The answer, once the board is over.
 *
 * The season's averages and the club ride along so the reveal can read like the
 * player detail hero. None of it is in the payload before `finished`.
 */
export type ShotChartAnswer = ChartPlayer & {
  season: string;
  ppg: number;
  rpg: number;
  apg: number;
  height: string;
  team: AnswerTeam | null;
};

export type ShotChartPuzzle = {
  number: number;
  date: string;
  maxGuesses: number;
  board: ShotChartBoard;
  /** Clues earned so far, in ladder order. Empty before the first miss. */
  reveals: ShotChartReveal[];
  guesses: number;
  finished: boolean;
  /** The answer, and only once the board is over. */
  answer: ShotChartAnswer | null;
  /** What this viewer guessed, oldest first. */
  history: ShotChartGuessRow[];
};

export type ShotChartGuessOutcome = {
  correct: boolean;
  /** The board as it now stands, ladder advanced if the guess was wrong. */
  puzzle: ShotChartPuzzle;
  /** The rung this miss added, or null on a hit or a final miss. */
  unlocked: ShotChartReveal | null;
};

export type ShotChartStats = {
  streak: number;
  played: number;
  solved: number;
  /** Guesses per solve, mean. `0` for a player yet to solve one. */
  average: number;
  /** Solve counts by guess number, index 0 being a first-guess hit. */
  distribution: number[];
};

export type ShotChartMe = {
  puzzle: ShotChartPuzzle;
  stats: ShotChartStats;
};

/**
 * The guess a board was solved on, or null while it is open or was missed.
 *
 * A miss that ends the board also sets `finished`, so `finished` alone cannot
 * tell a solve from a wipeout — the history can, and this is the one place that
 * reads it.
 */
export function solvedIn(puzzle: ShotChartPuzzle): number | null {
  const index = puzzle.history.findIndex((row) => row.correct);
  return index === -1 ? null : index + 1;
}

/* ── Calls ─────────────────────────────────────────────────────
 * The same endpoints the site's game uses, so the activity and the web board
 * are the same game rather than two boards that look alike.
 */

/**
 * Today's board with this viewer's progress, plus their record.
 *
 * One request rather than the site's two: inside Discord there is always a
 * session, so the signed-out puzzle read has no caller here.
 */
export function fetchShotChartMe(): Promise<ShotChartMe> {
  return apiGet<ShotChartMe>('/minigames/shot-chart/me');
}

/** Name search restricted to players who appear on a board. Two characters is the floor. */
export function searchShotChartPlayers(query: string): Promise<ChartPlayer[]> {
  if (query.trim().length < 2) return Promise.resolve([]);
  return apiGet<ChartPlayer[]>(
    `/minigames/shot-chart/players?q=${encodeURIComponent(query.trim())}`,
  );
}

/** Spend one guess. The response is the board as it now stands. */
export function submitChartGuess(playerId: string): Promise<ShotChartGuessOutcome> {
  return apiPost<ShotChartGuessOutcome>('/minigames/shot-chart/guess', { playerId });
}
