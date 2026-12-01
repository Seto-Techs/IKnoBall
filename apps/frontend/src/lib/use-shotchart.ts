import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ShotZoneId } from '@iknoball/shot-zones';
import { fetchJson, mutateJson } from './api';

/**
 * Shot Chart's API surface.
 *
 * Everything the game needs comes from `/minigames/shot-chart/*`: the day's
 * board, a name search restricted to players who appear on a board, and the
 * guess that advances the ladder. The board arrives as twelve tallies and the
 * league baseline that colours them — never a player, never a raw stat.
 *
 * The ladder's text is formatted on the server and arrives as `value`, so this
 * module has no banding logic to get wrong. A rung the server withheld is
 * simply absent from `reveals`.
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
  leagueFgPct: Record<ShotZoneId, number | null>;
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
  /** What this viewer guessed, oldest first. Empty when signed out. */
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

/** The board is public: the chart is the advertisement, and it names nobody. */
export function useShotChartPuzzle() {
  return useQuery({
    queryKey: ['shot-chart', 'puzzle'],
    queryFn: async () => {
      const res = await fetchJson<{ data: ShotChartPuzzle }>('/minigames/shot-chart/puzzle');
      return res.data;
    },
    // The board turns over at midnight ET; a tab left open all day should pick
    // up the new one rather than serve yesterday's chart forever.
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * Today's board with this viewer's progress, plus their record.
 *
 * Only asked for once there is a session: signed out, the public puzzle read is
 * the whole board, and the answer stays behind the ladder.
 */
export function useShotChartMe(enabled = true) {
  return useQuery({
    queryKey: ['shot-chart', 'me'],
    queryFn: async () => {
      const res = await fetchJson<{ data: ShotChartMe }>('/minigames/shot-chart/me');
      return res.data;
    },
    enabled,
    staleTime: 1000 * 60,
  });
}

/** Name search for the guess box. Two characters is the floor, as LeBronnect has. */
export function useShotChartPlayers(query: string) {
  const needle = query.trim();
  return useQuery({
    queryKey: ['shot-chart', 'players', needle],
    queryFn: async () => {
      const res = await fetchJson<{ data: ChartPlayer[] }>(
        `/minigames/shot-chart/players?q=${encodeURIComponent(needle)}`,
      );
      return res.data;
    },
    enabled: needle.length >= 2,
    staleTime: 1000 * 60 * 5,
  });
}

/**
 * Spend one guess.
 *
 * The server decides whether it was right and how far the ladder advances, so
 * the response replaces whatever the client believed. Both the puzzle and the
 * record are invalidated: the rung moved, and a finished board moves the streak.
 */
export function useShotChartGuess() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (playerId: string) =>
      mutateJson<{ data: ShotChartGuessOutcome }>('POST', '/minigames/shot-chart/guess', {
        playerId,
      }).then((res) => res.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['shot-chart'] });
    },
  });
}
