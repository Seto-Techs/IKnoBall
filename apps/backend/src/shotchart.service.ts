import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { and, eq, gte, lt, lte, sql, sum } from 'drizzle-orm';
import {
  playerGameShotZones,
  playerSeasonStats,
  playerTeamSeasons,
  players,
  shotChartGuesses,
  shotChartPuzzles,
  teams,
} from '@iknoball/database';
import { SHOT_ZONE_IDS, type ShotZoneId } from '@iknoball/shot-zones';
import { DatabaseService } from './infrastructure/database/database.service';
import { getPreviousSeason, seasonForDate } from './common/season';
import { fold, puzzleDate, puzzleNumber, rankOf, seedOf, shiftDate } from './common/daily';

/** The slug the draw's seed is derived from, so two games cannot draw the same board. */
const GAME = 'shot-chart';

/**
 * Day one. The first board anyone plays is #1, not the middle of a count that
 * started before there was a game.
 *
 * It is the day the game shipped — 1 December 2026, the release that put it
 * live. A future epoch would make every board number zero or negative, and an
 * epoch before the ship date is what gave the launch board a number from a
 * week that never existed. Migration 0018 renumbers any board published under
 * the old epoch.
 */
const EPOCH = Date.UTC(2026, 11, 1);

/**
 * How many field-goal attempts a player-season needs to be a board.
 *
 * Below this a chart is mostly empty zones, and a mostly empty chart is a clue
 * about the import rather than about the shooter.
 *
 * 500 rather than 400, because 400 admitted a fifth of the pool at under ten
 * points a game — Rob Dillingham, Gabe Vincent, Dominick Barlow. The ladder
 * already narrowed to one name by its third rung, so the game was never short of
 * clues; it was asking a player to recall a name they had no picture of. The
 * floor is the fix for that, not more reveals.
 */
const MIN_FGA = 500;

/**
 * And a scoring floor, for the same reason.
 *
 * The attempt floor alone still leaves high-volume bench players who take a lot
 * of shots in few minutes. Ten points a game is the line below which a season is
 * not something a fan carries in their head, and at 500 attempts it removes
 * exactly that tail: the lowest-scoring board becomes Caleb Martin at 10.0.
 */
const MIN_PPG = 10;

/**
 * The regular season is the only timeframe a board is drawn from. Preseason
 * charts are a handful of games against mixed lineups, and playoff charts are
 * keyed to a matchup, so both would be guessable from the schedule rather than
 * from the shooting.
 */
const STATS_TIMEFRAME = 'ByYear-regular';

/**
 * A board is only drawn from a season that is over.
 *
 * The chart is frozen when the board publishes, so a live season would still be
 * fair within a day — but the answer's attributes are read live, and more to the
 * point the pool is rebuilt daily, so a season in progress would have boards
 * appear and disappear as players crossed the attempt floor. A finished season
 * is a fixed set of player-seasons, which is what "the same board for everyone"
 * needs. Today's season is derived rather than listed so this cannot go stale.
 */
const LATEST_SEASON = getPreviousSeason(seasonForDate());

/** Guesses allowed before the answer is revealed. Six, as Wordle has. */
export const MAX_GUESSES = 6;

/**
 * How many days a player is kept off the board after appearing on it.
 *
 * Without a window the draw is uniform over the pool, which means a birthday
 * problem rather than a schedule: over a year, one player comes back twice
 * inside a week and a third of the pool repeats. A player seeing a face they
 * solved on Tuesday reads as a bug, so the draw skips anyone used inside the
 * window. 180 days is long enough to make a repeat feel like an event and short
 * enough that a 333-player pool still has ~150 free names on any given day.
 */
const NO_REPEAT_DAYS = 180;

/**
 * The reveal ladder, in the order the misses earn it.
 *
 * The shooting line is **free** — it is served with the board rather than earned,
 * because the chart's twelve zone tallies already sum to it, so charging a guess
 * for it spent the opening move on arithmetic the player could do. That leaves
 * five paid rungs, one per miss, and the sixth miss reveals the answer.
 *
 * Position leads because it is the widest true statement about a player: it
 * halves the field without naming anyone, and it is a fact a fan can hold from
 * the chart alone once they see where the shots come from. The three rates
 * follow, narrowing hardest in the middle where a player has a theory but not a
 * name. Team lands last as the confirmation — it is the strongest single
 * attribute, so early it would be an answer key, but as the final rung it turns a
 * shortlist into a name, which is the last clue's job.
 *
 * Measured against the 500-attempt, 10-point pool, the median board leaves ~28
 * candidates after the free shooting line, ~8 after position, ~3 after points,
 * ~1 after rebounds, and a name after assists.
 */
export const REVEAL_LADDER = ['position', 'ppg', 'rpg', 'apg', 'team'] as const;
export type RevealRung = 'shooting' | (typeof REVEAL_LADDER)[number];

/**
 * The width of each per-game band, in whole points and rebounds.
 *
 * A rate is shown as the band it falls in, never the exact figure: `8.7 ppg` is
 * a lookup, while `8–12 ppg` still leaves the reader deciding. Widening them
 * flattens the ladder into a freebie; narrowing them turns the last two misses
 * into a single name. Measured against the 500-attempt, 10-point pool.
 */
const BAND_WIDTH = { rpg: 2, ppg: 5, apg: 2 } as const;

/** One zone's tally, as the chart draws it. */
export type ZoneStat = {
  id: ShotZoneId;
  fga: number;
  fgm: number;
  fgPct: number | null;
};

/**
 * The board: everything the card shows before a single guess, which is the
 * season, the chart, and nothing about who took the shots.
 *
 * `leagueFgPct` colours the chart, so it is part of the clue rather than a
 * separate read, and it is served with the board for that reason.
 */
export type ShotChartBoard = {
  season: string;
  totalFga: number;
  totalFgm: number;
  zones: ZoneStat[];
  leagueFgPct: Record<string, number | null>;
};

/** A player the guess box can offer. */
export type ChartPlayerRef = {
  id: string;
  externalId: string;
  name: string;
};

/**
 * The answer, once the board is over.
 *
 * Carries what the player card prints — the season's averages, the height, and
 * the club he shot it for with its colour — so the reveal reads like the player
 * detail hero rather than a bare name. Every field here is withheld until
 * `finished` is true; before that the payload holds none of it.
 */
export type ChartAnswer = ChartPlayerRef & {
  season: string;
  ppg: number;
  rpg: number;
  apg: number;
  height: string;
  /** The club he played that season for, or null when the season has no row. */
  team: { abbr: string; name: string; color: string | null } | null;
};

/**
 * One revealed clue. `kind` says which rung it is so the client can label it
 * without matching on the text, and `value` is already formatted for display:
 * the server owns the banding, so a client cannot be handed the exact figure.
 */
export type Reveal = {
  kind: RevealRung;
  label: string;
  value: string;
};

export type GuessRow = {
  playerId: string;
  externalId: string;
  name: string;
  correct: boolean;
};

export type ShotChartPuzzle = {
  number: number;
  date: string;
  /** Guesses allowed in total. The client draws its remaining count from it. */
  maxGuesses: number;
  board: ShotChartBoard;
  /** Clues earned so far, in ladder order. Empty before the first miss. */
  reveals: Reveal[];
  /** Guesses spent, so a reopened tab resumes at the right rung. */
  guesses: number;
  /** True once the board is over, by a right answer or by running out. */
  finished: boolean;
  /** The answer, and only once the board is finished. */
  answer: ChartAnswer | null;
  /** What the viewer guessed, oldest first. Empty for a signed-out reader. */
  history: GuessRow[];
};

export type GuessOutcome = {
  correct: boolean;
  /** The board as it now stands, ladder advanced if the guess was wrong. */
  puzzle: ShotChartPuzzle;
  /** The rung this miss just added, or null on a hit or a final miss. */
  unlocked: Reveal | null;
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

/** A player-season in the pool, with everything the ladder reveals. */
type PoolEntry = {
  playerId: string;
  season: string;
  externalId: string;
  name: string;
  fgPct: number;
  fg3Pct: number;
  rpg: number;
  ppg: number;
  apg: number;
  height: string;
  /** Raw feed position, normalised by `positionLabel` at reveal time. */
  position: string | null;
  /** The club he played that season for, as a display name. */
  team: string;
};

/**
 * A band of a per-game rate, as it is shown: the floor and the ceiling it spans.
 * Whole numbers because a rate is a rate — the reader compares tiers, not tenths.
 */
export function bandOf(value: number, width: number): string {
  const low = Math.floor(value / width) * width;
  return `${low}–${low + width}`;
}

/** Height as the card prints it: `6-7` becomes `6'7"`. */
export function heightLabel(height: string): string {
  const match = /^(\d+)-(\d+)$/.exec(height.trim());
  return match ? `${match[1]}'${match[2]}"` : height;
}

/**
 * The clue a rung shows, formatted on the server.
 *
 * Every value that is not a shooting percentage is banded, and the banding
 * happens here rather than in the client so an exact figure cannot leak through
 * a payload the reader was not owed. `null` means the rung cannot be shown for
 * this board — a stat the import never carried — and the ladder then skips it
 * rather than printing a hole.
 */
export function revealFor(rung: RevealRung, entry: PoolEntry): Reveal | null {
  switch (rung) {
    case 'shooting':
      // The one rung shown to a decimal, as asked for: a shooting line is a
      // profile rather than a lookup, and the chart already implies most of it.
      // The stored figures are fractions, so they are scaled here rather than
      // printed as `0.4%`.
      return {
        kind: rung,
        label: 'FG% · 3P%',
        value: `${(entry.fgPct * 100).toFixed(1)}% · ${(entry.fg3Pct * 100).toFixed(1)}%`,
      };
    case 'rpg':
      return { kind: rung, label: 'Rebounds', value: bandOf(entry.rpg, BAND_WIDTH.rpg) };
    case 'ppg':
      return { kind: rung, label: 'Points', value: bandOf(entry.ppg, BAND_WIDTH.ppg) };
    case 'position':
      // The site's own vocabulary, not the feed's: the import carries `G`, `F`,
      // `C`, `G-F`, `F-C` and one stray `Guard`, so the raw string is normalised
      // to a bucket a reader would use.
      return { kind: rung, label: 'Position', value: positionLabel(entry.position) };
    case 'apg':
      return { kind: rung, label: 'Assists', value: bandOf(entry.apg, BAND_WIDTH.apg) };
    case 'team':
      return { kind: rung, label: 'Team', value: entry.team };
  }
}

/**
 * The feed's position string, as a reader would say it.
 *
 * The import is inconsistent — `G`, `F`, `C`, plus hybrids in either order and
 * one plain `Guard` — so this collapses it to five buckets. A hybrid keeps both
 * halves, because `Guard-Forward` is the honest description of a wing and the
 * narrowing still leaves every pure guard out.
 */
export function positionLabel(position: string | null): string {
  const raw = (position ?? '').toUpperCase();
  if (!raw) return '—';
  const guard = raw.includes('G');
  const forward = raw.includes('F');
  const center = raw.includes('C');
  if (guard && forward && !center) return 'Guard-Forward';
  if (forward && center) return 'Forward-Center';
  if (guard) return 'Guard';
  if (center) return 'Center';
  return 'Forward';
}

@Injectable()
export class ShotChartService {
  private readonly logger = new Logger(ShotChartService.name);

  constructor(private readonly database: DatabaseService) {}

  private get db() {
    return this.database.db;
  }

  /* ── The pool ──────────────────────────────────────────────── */

  /**
   * The player-seasons that clear the attempt floor, aggregated once.
   *
   * Kept as a subquery rather than a `having` over the join so the 617k shot
   * rows are summed before anything is joined to them: the covering index on
   * `(season, statsTimeframe, zoneId, fga, fgm)` answers it from the index alone,
   * and the player and stat joins then run over ~860 rows instead of 617k.
   */
  private boardAggregates() {
    return this.db
      .select({
        playerId: playerGameShotZones.playerId,
        season: playerGameShotZones.season,
      })
      .from(playerGameShotZones)
      .where(
        and(
          eq(playerGameShotZones.statsTimeframe, STATS_TIMEFRAME),
          lte(playerGameShotZones.season, LATEST_SEASON),
        ),
      )
      .groupBy(playerGameShotZones.playerId, playerGameShotZones.season)
      .having(sql`sum(${playerGameShotZones.fga}) >= ${MIN_FGA}`)
      .as('board');
  }

  /** The join from a board to the player and the season the ladder reveals. */
  private poolQuery() {
    const board = this.boardAggregates();
    return (
      this.db
        .select({
          playerId: board.playerId,
          season: board.season,
          externalId: players.externalId,
          name: sql<string>`coalesce(${players.displayName}, ${players.firstName} || ' ' || ${players.lastName})`,
          fgPct: playerSeasonStats.fgPct,
          fg3Pct: playerSeasonStats.fg3Pct,
          rpg: playerSeasonStats.rebPerGame,
          ppg: playerSeasonStats.ptsPerGame,
          apg: playerSeasonStats.astPerGame,
          height: players.height,
          position: players.position,
          team: sql<string>`coalesce(${teams.fullName}, '—')`,
        })
        .from(board)
        .innerJoin(players, eq(players.id, board.playerId))
        .innerJoin(
          playerSeasonStats,
          and(
            eq(playerSeasonStats.playerId, board.playerId),
            eq(playerSeasonStats.season, board.season),
            eq(playerSeasonStats.statsTimeframe, STATS_TIMEFRAME),
            // The scoring floor lives here, not in the aggregate: it is a fact
            // about the season row, and a board below it is one a fan has no
            // picture of even when the attempts are high.
            gte(playerSeasonStats.ptsPerGame, MIN_PPG),
          ),
        )
        .leftJoin(
          playerTeamSeasons,
          and(
            eq(playerTeamSeasons.playerId, board.playerId),
            eq(playerTeamSeasons.season, board.season),
          ),
        )
        .leftJoin(teams, eq(teams.abbreviation, playerTeamSeasons.teamAbbr))
        // The order is load-bearing, not cosmetic: the draw indexes into this
        // array with `seed % length`, so an unordered result would make the same
        // seed land on a different board whenever the planner chose a different
        // join order or a parallel scan split the rows differently. That is not
        // hypothetical — it was observed between two runs of the same query.
        .orderBy(board.playerId, board.season)
    );
  }

  /**
   * Every board the draw can pick from.
   *
   * Read whole because the draw has to be a pure function of the date: choosing
   * a row in SQL would need the seed inside the query, and then the board could
   * not be rebuilt from the stored seed alone. ~860 rows, so this is cheap.
   */
  private async loadPool(): Promise<PoolEntry[]> {
    const rows = await this.poolQuery();
    // A board with a missing stat cannot be revealed, and a rung that is always
    // blank reads as a free miss. The live pool has no nulls in any of these, so
    // this is a guard rather than a filter.
    return rows.filter(isRevealable);
  }

  /**
   * One board's stats, for the reveal.
   *
   * Read straight from the season row rather than through the pool: the puzzle
   * row already proved this season cleared the attempt floor when it was
   * published, so re-running the 617k-row aggregate to check again would be
   * work for nothing.
   */
  private async entryFor(playerId: string, season: string): Promise<PoolEntry | null> {
    const [row] = await this.db
      .select({
        playerId: playerSeasonStats.playerId,
        season: playerSeasonStats.season,
        externalId: players.externalId,
        name: sql<string>`coalesce(${players.displayName}, ${players.firstName} || ' ' || ${players.lastName})`,
        fgPct: playerSeasonStats.fgPct,
        fg3Pct: playerSeasonStats.fg3Pct,
        rpg: playerSeasonStats.rebPerGame,
        ppg: playerSeasonStats.ptsPerGame,
        apg: playerSeasonStats.astPerGame,
        height: players.height,
        position: players.position,
        team: sql<string>`coalesce(${teams.fullName}, '—')`,
      })
      .from(playerSeasonStats)
      .innerJoin(players, eq(players.id, playerSeasonStats.playerId))
      .leftJoin(
        playerTeamSeasons,
        and(
          eq(playerTeamSeasons.playerId, playerSeasonStats.playerId),
          eq(playerTeamSeasons.season, playerSeasonStats.season),
        ),
      )
      .leftJoin(teams, eq(teams.abbreviation, playerTeamSeasons.teamAbbr))
      .where(
        and(
          eq(playerSeasonStats.playerId, playerId),
          eq(playerSeasonStats.season, season),
          eq(playerSeasonStats.statsTimeframe, STATS_TIMEFRAME),
        ),
      )
      .limit(1);

    return row && isRevealable(row) ? row : null;
  }

  /* ── Today's board ─────────────────────────────────────────── */

  /**
   * The day's board, read from the database and published on first request.
   *
   * The draw is a pure function of the date, but the pool it draws from is not:
   * a season import changes it, so a board drawn this morning can be a different
   * one this afternoon. Publishing the row freezes it, and the stored seed means
   * it can be rebuilt even after the pool has moved on.
   */
  private async puzzleRecord(date: string) {
    const published = await this.findPuzzleRow(date);
    if (published) return published;

    const seed = seedOf(`${GAME}:${date}`);
    const pool = await this.loadPool();
    if (pool.length === 0) {
      throw new BadRequestException('No player-season is eligible for a board yet');
    }

    // Anyone who has been the answer inside the window sits this one out. Keyed
    // on the player rather than the player-season: the same man in a different
    // year is a different chart but the same face, and a repeat is what the
    // window is there to prevent.
    const recent = await this.recentAnswers(date);
    const eligible = pool.filter((row) => !recent.has(row.playerId));
    // The pool is 333 players against a 180-day window, so this cannot empty —
    // but falling back to the whole pool beats refusing to publish a board.
    const candidates = eligible.length > 0 ? eligible : pool;

    const pick = candidates[seed % candidates.length];

    const [inserted] = await this.db
      .insert(shotChartPuzzles)
      .values({
        puzzleDate: date,
        puzzleNumber: puzzleNumber(date, EPOCH),
        seed,
        playerId: pick.playerId,
        season: pick.season,
        chart: await this.chartFor(pick.playerId, pick.season),
      })
      // A second instance can publish between the read and here; whichever row
      // lands first is the day's board, and players may already be on it.
      .onConflictDoNothing()
      .returning();

    if (inserted) {
      this.logger.log(`Shot Chart board #${inserted.puzzleNumber} published for ${date}`);
      return inserted;
    }

    const raced = await this.findPuzzleRow(date);
    if (!raced) throw new Error('The day’s shot-chart board was not published');
    return raced;
  }

  /** Players who were the answer on a board inside the no-repeat window. */
  private async recentAnswers(date: string): Promise<Set<string>> {
    const rows = await this.db
      .select({ playerId: shotChartPuzzles.playerId })
      .from(shotChartPuzzles)
      .where(
        and(
          gte(shotChartPuzzles.puzzleDate, shiftDate(date, -NO_REPEAT_DAYS)),
          lt(shotChartPuzzles.puzzleDate, date),
        ),
      );
    return new Set(rows.map((row) => row.playerId));
  }

  private async findPuzzleRow(date: string) {
    const [row] = await this.db
      .select()
      .from(shotChartPuzzles)
      .where(eq(shotChartPuzzles.puzzleDate, date))
      .limit(1);
    return row;
  }

  /**
   * The chart for one player-season: the twelve tallies and the league baseline
   * that colours them, read in the same two queries the player page uses so the
   * two surfaces cannot disagree about a zone.
   */
  private async chartFor(playerId: string, season: string): Promise<ShotChartBoard> {
    const [rows, leagueRows] = await Promise.all([
      this.db
        .select({
          zoneId: playerGameShotZones.zoneId,
          fga: sum(playerGameShotZones.fga),
          fgm: sum(playerGameShotZones.fgm),
        })
        .from(playerGameShotZones)
        .where(
          and(
            eq(playerGameShotZones.playerId, playerId),
            eq(playerGameShotZones.season, season),
            eq(playerGameShotZones.statsTimeframe, STATS_TIMEFRAME),
          ),
        )
        .groupBy(playerGameShotZones.zoneId),
      this.db
        .select({
          zoneId: playerGameShotZones.zoneId,
          fga: sum(playerGameShotZones.fga),
          fgm: sum(playerGameShotZones.fgm),
        })
        .from(playerGameShotZones)
        .where(
          and(
            eq(playerGameShotZones.season, season),
            eq(playerGameShotZones.statsTimeframe, STATS_TIMEFRAME),
          ),
        )
        .groupBy(playerGameShotZones.zoneId),
    ]);

    const byZone = new Map(rows.map((row) => [row.zoneId, row]));
    // Emitted in taxonomy order with a zeroed entry for any zone with no row, so
    // the client always receives the full partition and never has to reason
    // about which zones are absent. `sum()` returns a bigint string, hence the
    // coercion.
    const zones: ZoneStat[] = SHOT_ZONE_IDS.map((zoneId) => {
      const row = byZone.get(zoneId);
      const fga = Number(row?.fga ?? 0);
      const fgm = Number(row?.fgm ?? 0);
      return { id: zoneId, fga, fgm, fgPct: fga > 0 ? round1((fgm / fga) * 100) : null };
    });

    const leagueByZone = new Map(leagueRows.map((row) => [row.zoneId, row]));
    const leagueFgPct: Record<string, number | null> = {};
    for (const zoneId of SHOT_ZONE_IDS) {
      const row = leagueByZone.get(zoneId);
      const fga = Number(row?.fga ?? 0);
      const fgm = Number(row?.fgm ?? 0);
      leagueFgPct[zoneId] = fga > 0 ? round1((fgm / fga) * 100) : null;
    }

    return {
      season,
      totalFga: zones.reduce((total, zone) => total + zone.fga, 0),
      totalFgm: zones.reduce((total, zone) => total + zone.fgm, 0),
      zones,
      leagueFgPct,
    };
  }

  /* ── Playing ───────────────────────────────────────────────── */

  /** The viewer's guesses for a board, oldest first. */
  private async guessesFor(userId: string | null, puzzleId: string): Promise<GuessRow[]> {
    if (!userId) return [];
    const rows = await this.db
      .select({
        playerId: shotChartGuesses.guessedPlayerId,
        correct: shotChartGuesses.correct,
        externalId: players.externalId,
        displayName: players.displayName,
        firstName: players.firstName,
        lastName: players.lastName,
      })
      .from(shotChartGuesses)
      .innerJoin(players, eq(players.id, shotChartGuesses.guessedPlayerId))
      .where(and(eq(shotChartGuesses.userId, userId), eq(shotChartGuesses.puzzleId, puzzleId)))
      .orderBy(shotChartGuesses.guessOrder);

    return rows.map((row) => ({
      playerId: row.playerId,
      externalId: row.externalId,
      name: row.displayName ?? `${row.firstName} ${row.lastName}`,
      correct: row.correct,
    }));
  }

  /**
   * The board as the viewer sees it: the chart, the clues their misses have
   * earned, and the answer only if the board is over.
   *
   * The stored guesses are the source of truth for the rung rather than a
   * counter, so a reopened tab and a fresh guess cannot disagree about how much
   * has been revealed.
   */
  private async view(
    record: typeof shotChartPuzzles.$inferSelect,
    userId: string | null,
  ): Promise<ShotChartPuzzle> {
    const history = await this.guessesFor(userId, record.id);
    const solved = history.some((guess) => guess.correct);
    const finished = solved || history.length >= MAX_GUESSES;
    // Only misses earn rungs. A hit ends the board and reveals the answer, so
    // counting it would hand back one more clue than the player was owed — and
    // a first-guess solve would show a full shooting line they never needed.
    const misses = history.filter((guess) => !guess.correct).length;

    return {
      number: record.puzzleNumber,
      date: record.puzzleDate,
      maxGuesses: MAX_GUESSES,
      board: record.chart as ShotChartBoard,
      reveals: await this.revealsUpTo(misses, record.playerId, record.season),
      guesses: history.length,
      finished,
      answer: finished ? await this.refOf(record.playerId, record.season) : null,
      history,
    };
  }

  /**
   * The clues `guesses` misses have earned.
   *
   * A miss earns the rung at its own index: the first miss unlocks the shooting
   * line, the second rebounds, and so on. Rungs that cannot be shown are skipped
   * rather than consuming a miss, so the ladder never stalls on a board with a
   * gap in its data.
   */
  private async revealsUpTo(guesses: number, playerId: string, season: string): Promise<Reveal[]> {
    const entry = await this.entryFor(playerId, season);
    if (!entry) return [];
    // The shooting line always leads, because it is not earned — the chart's own
    // tallies already sum to it, so it is served with the board.
    const shooting = revealFor('shooting', entry);
    const earned = REVEAL_LADDER.slice(0, Math.min(guesses, REVEAL_LADDER.length))
      .map((rung) => revealFor(rung, entry))
      .filter((reveal): reveal is Reveal => reveal !== null);
    return shooting ? [shooting, ...earned] : earned;
  }

  /**
   * The answer card's data: the player, his season averages, and the club.
   *
   * Read at reveal time rather than stored on the puzzle row, so the row never
   * holds a stat the client is not owed. The team join is on the same season the
   * chart covers, which is what makes the colour the right one — a player traded
   * mid-career has a different club in each year.
   */
  private async refOf(playerId: string, season: string): Promise<ChartAnswer> {
    const [row] = await this.db
      .select({
        id: players.id,
        externalId: players.externalId,
        displayName: players.displayName,
        firstName: players.firstName,
        lastName: players.lastName,
        height: players.height,
        ppg: playerSeasonStats.ptsPerGame,
        rpg: playerSeasonStats.rebPerGame,
        apg: playerSeasonStats.astPerGame,
        teamAbbr: playerTeamSeasons.teamAbbr,
        teamName: teams.fullName,
        teamColor: teams.primaryColor,
      })
      .from(players)
      .leftJoin(
        playerSeasonStats,
        and(
          eq(playerSeasonStats.playerId, players.id),
          eq(playerSeasonStats.season, season),
          eq(playerSeasonStats.statsTimeframe, STATS_TIMEFRAME),
        ),
      )
      .leftJoin(
        playerTeamSeasons,
        and(eq(playerTeamSeasons.playerId, players.id), eq(playerTeamSeasons.season, season)),
      )
      .leftJoin(teams, eq(teams.abbreviation, playerTeamSeasons.teamAbbr))
      .where(eq(players.id, playerId))
      .limit(1);
    if (!row) throw new BadRequestException('That player does not exist');
    return {
      id: row.id,
      externalId: row.externalId,
      name: row.displayName ?? `${row.firstName} ${row.lastName}`,
      season,
      ppg: row.ppg ?? 0,
      rpg: row.rpg ?? 0,
      apg: row.apg ?? 0,
      height: row.height ?? '',
      team:
        row.teamAbbr && row.teamName
          ? { abbr: row.teamAbbr, name: row.teamName, color: row.teamColor ?? null }
          : null,
    };
  }

  /** Whether the id names a real player. Used to reject a guess for a phantom. */
  private async assertPlayerExists(playerId: string): Promise<void> {
    const [row] = await this.db
      .select({ id: players.id })
      .from(players)
      .where(eq(players.id, playerId))
      .limit(1);
    if (!row) throw new BadRequestException('That player does not exist');
  }

  /** The day's board for the API, with the viewer's progress folded in. */
  async getPuzzle(userId: string | null, date = puzzleDate()): Promise<ShotChartPuzzle> {
    return this.view(await this.puzzleRecord(date), userId);
  }

  /** Names matching `query`, restricted to players who appear on some board. */
  async searchPlayers(query: string, limit = 8): Promise<ChartPlayerRef[]> {
    const needle = query.trim();
    if (needle.length < 2) return [];

    const folded = fold(needle);
    const pool = await this.loadPool();
    const seen = new Map<string, ChartPlayerRef & { rank: number }>();
    for (const row of pool) {
      const rank = rankOf(row.name, folded);
      if (rank === null) continue;
      const existing = seen.get(row.playerId);
      if (!existing || rank < existing.rank) {
        seen.set(row.playerId, {
          id: row.playerId,
          externalId: row.externalId,
          name: row.name,
          rank,
        });
      }
    }

    return [...seen.values()]
      .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
      .slice(0, limit)
      .map(({ rank: _rank, ...ref }) => ref);
  }

  /**
   * Record a guess and report the board it leaves behind.
   *
   * The client's word is worth nothing: the answer comes from the published row,
   * the guess order is the count of rows already stored, and a board that is
   * already over cannot be guessed again. A guess for a player who does not
   * exist is rejected rather than stored, so the history cannot hold a phantom.
   */
  async guess(userId: string, playerId: string, date = puzzleDate()): Promise<GuessOutcome> {
    const record = await this.puzzleRecord(date);
    const history = await this.guessesFor(userId, record.id);

    if (history.some((guess) => guess.correct) || history.length >= MAX_GUESSES) {
      // The board is over. Report it as it stands rather than spending a guess
      // that does not exist; the client shows the answer from `puzzle.answer`.
      return { correct: false, puzzle: await this.view(record, userId), unlocked: null };
    }
    if (history.some((guess) => guess.playerId === playerId)) {
      throw new BadRequestException('You have already guessed that player today');
    }

    await this.assertPlayerExists(playerId);
    // A guess for a man who never played an eligible season can never be right,
    // so charging a miss for it would be taking a guess for a typo. The pool is
    // the game's own universe, and a name outside it is a bad guess rather than
    // a wrong one. Checked against the shot rows directly so the index on
    // `(playerId, season, statsTimeframe)` answers it, rather than rebuilding the
    // whole pool for one yes/no.
    const [eligible] = await this.db
      .select({ season: playerGameShotZones.season })
      .from(playerGameShotZones)
      .where(
        and(
          eq(playerGameShotZones.playerId, playerId),
          eq(playerGameShotZones.statsTimeframe, STATS_TIMEFRAME),
          lte(playerGameShotZones.season, LATEST_SEASON),
        ),
      )
      .groupBy(playerGameShotZones.season)
      .having(sql`sum(${playerGameShotZones.fga}) >= ${MIN_FGA}`)
      .limit(1);
    if (!eligible) throw new BadRequestException('That player has no eligible season');

    const correct = playerId === record.playerId;

    const [inserted] = await this.db
      .insert(shotChartGuesses)
      .values({
        userId,
        puzzleId: record.id,
        guessOrder: history.length + 1,
        guessedPlayerId: playerId,
        correct,
      })
      // The unique key on the order is what makes the ladder honest: a double
      // submit loses the race and changes nothing, rather than spending two
      // misses on one guess.
      .onConflictDoNothing()
      .returning({ id: shotChartGuesses.id });

    if (!inserted) {
      // A concurrent submission took this rung with a different player. Report
      // the board as it now stands instead of pretending this guess landed.
      return { correct: false, puzzle: await this.view(record, userId), unlocked: null };
    }

    const puzzle = await this.view(record, userId);
    // A hit ends the board, and so does the sixth miss — neither unlocks a rung.
    const unlocked =
      correct || puzzle.finished ? null : (puzzle.reveals[puzzle.reveals.length - 1] ?? null);

    return { correct, puzzle, unlocked };
  }

  /** The viewer's record across every board they have played. */
  async stats(userId: string): Promise<ShotChartStats> {
    const rows = await this.db
      .select({
        puzzleDate: shotChartPuzzles.puzzleDate,
        solved: sql<boolean>`bool_or(${shotChartGuesses.correct})`,
        solvedIn: sql<
          number | null
        >`min(${shotChartGuesses.guessOrder}) filter (where ${shotChartGuesses.correct})`,
      })
      .from(shotChartGuesses)
      .innerJoin(shotChartPuzzles, eq(shotChartPuzzles.id, shotChartGuesses.puzzleId))
      .where(eq(shotChartGuesses.userId, userId))
      .groupBy(shotChartPuzzles.puzzleDate)
      .orderBy(sql`${shotChartPuzzles.puzzleDate} desc`);

    const played = new Set(rows.map((row) => row.puzzleDate));
    const today = puzzleDate();
    // A streak survives a missed morning: it counts back from today when today
    // is played and from yesterday when it is not, so it breaks only once a
    // whole day passes unplayed.
    let cursor = played.has(today) ? today : shiftDate(today, -1);
    let streak = 0;
    while (played.has(cursor)) {
      streak += 1;
      cursor = shiftDate(cursor, -1);
    }

    const solved = rows.filter((row) => row.solved && row.solvedIn !== null);
    const distribution = Array.from({ length: MAX_GUESSES }, () => 0);
    for (const row of solved) {
      const index = Number(row.solvedIn) - 1;
      if (index >= 0 && index < MAX_GUESSES) distribution[index] += 1;
    }

    return {
      streak,
      played: rows.length,
      solved: solved.length,
      average:
        solved.length === 0
          ? 0
          : solved.reduce((total, row) => total + Number(row.solvedIn), 0) / solved.length,
      distribution,
    };
  }
}

const round1 = (value: number) => Math.round(value * 10) / 10;

/**
 * Whether a pool row carries every stat the ladder reveals.
 *
 * The live pool has no nulls in any of them, so this is a guard rather than a
 * filter: a row that failed it would print a blank rung, which reads as a free
 * miss. Written as a predicate so the caller gets the narrowed type back.
 */
function isRevealable(
  row: Omit<PoolEntry, 'fgPct' | 'fg3Pct' | 'rpg' | 'ppg' | 'apg' | 'height' | 'team'> & {
    fgPct: number | null;
    fg3Pct: number | null;
    rpg: number | null;
    ppg: number | null;
    apg: number | null;
    height: string | null;
    team: string | null;
  },
): row is PoolEntry {
  return (
    row.fgPct !== null &&
    row.fg3Pct !== null &&
    row.rpg !== null &&
    row.ppg !== null &&
    row.apg !== null &&
    row.height !== null &&
    // A board with no club cannot show the team rung, and a rung that is always
    // blank reads as a free miss. The 500/10 pool has no such rows.
    row.team !== null &&
    row.team !== '—'
  );
}
