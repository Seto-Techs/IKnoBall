import { scheduleDays, scheduleGames, schedulePointsLeaders } from '@iknoball/database';
import { and, eq, ne, notInArray, sql } from 'drizzle-orm';
import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash } from 'crypto';
import { NbaScheduleClient, NbaScheduleResponse } from './nba-schedule.client';
import { DatabaseService } from './database.service';
import { RedisService } from './redis.service';
import { QueueService } from './queue.service';
import { resolveCurrentSeason } from './season';

type ScheduleGameInput =
  NbaScheduleResponse['leagueSchedule']['gameDates'][number]['games'][number];

/**
 * The daily sync refreshes today plus the next six days.
 *
 * A game seeded while its participants were still undecided — the NBA Cup final,
 * a playoff game waiting on a series — keeps that placeholder row until the day
 * it is played if only today is refreshed. The feed fills the matchup in days
 * earlier, so a forward window picks it up (and keeps the tip-off time honest)
 * before the game reaches the slate.
 */
export const SCHEDULE_SYNC_DAYS = 7;

/** Inclusive `YYYY-MM-DD` dates from `today` through the rest of the window. */
export function syncWindowDates(today: string, span = SCHEDULE_SYNC_DAYS): string[] {
  const anchor = new Date(`${today}T12:00:00.000Z`);
  if (Number.isNaN(anchor.getTime())) return [today];
  const dates: string[] = [];
  for (let offset = 0; offset < Math.max(span, 1); offset += 1) {
    const date = new Date(anchor);
    date.setUTCDate(anchor.getUTCDate() + offset);
    dates.push(date.toISOString().slice(0, 10));
  }
  return dates;
}

@Injectable()
export class ScheduleSyncService {
  private readonly logger = new Logger(ScheduleSyncService.name);
  private readonly timeZone = process.env.NBA_SCHEDULE_TIMEZONE || 'America/New_York';

  constructor(
    private readonly nbaScheduleClient: NbaScheduleClient,
    private readonly database: DatabaseService,
    private readonly redisService: RedisService,
    private readonly queueService: QueueService,
  ) {}

  @Cron(process.env.NBA_SCHEDULE_CRON || '0 0 * * *', {
    timeZone: process.env.NBA_SCHEDULE_TIMEZONE || 'America/New_York',
  })
  async scheduleDailySync() {
    await this.queueService.enqueueSyncSchedule(`syncSchedule-${Date.now()}`);
  }

  async syncUpcomingSchedule() {
    const season = resolveCurrentSeason();
    const leagueId = process.env.NBA_LEAGUE_ID || '00';

    const today = this.getTodayDateString();
    const windowDates = syncWindowDates(today);
    const through = windowDates[windowDates.length - 1];
    const startedAt = Date.now();
    this.logger.log(
      `syncSchedule start window=${today}..${through} season=${season} league=${leagueId}`,
    );

    const response = await this.nbaScheduleClient.fetchLeagueSchedule(season, leagueId);
    await this.syncLiveGamesToRedis(response);

    const inWindow = new Set(windowDates);
    const windowDays = response.leagueSchedule.gameDates.filter((entry) => {
      const date = this.normalizeGameDate(entry.gameDate);
      return date !== null && inWindow.has(date);
    });
    if (windowDays.length === 0) {
      this.logger.log(`syncSchedule skip window=${today}..${through} no games`);
      return;
    }

    const totalGames = windowDays.reduce((total, day) => total + day.games.length, 0);
    let processed = 0;

    for (const daySchedule of windowDays) {
      const date = this.normalizeGameDate(daySchedule.gameDate);
      if (!date) continue;

      const dayPayload = {
        meta: response.meta,
        leagueSchedule: {
          seasonYear: response.leagueSchedule.seasonYear,
          leagueId: response.leagueSchedule.leagueId,
          gameDates: [daySchedule],
        },
      };

      const hash = this.hashPayload(dayPayload);
      const scheduleDay = await this.upsertScheduleDay(date, response, hash);
      if (!scheduleDay.changed) {
        this.logger.log(`syncSchedule unchanged date=${date}`);
        await this.cleanupRedisIfFinal(date);
        continue;
      }

      await this.upsertScheduleGames(
        scheduleDay.id,
        date,
        daySchedule.games,
        processed,
        totalGames,
      );
      processed += daySchedule.games.length;
      await this.cleanupStaleGames(
        scheduleDay.id,
        daySchedule.games.map((g) => g.gameId),
      );
      await this.saveRedisGameIds(
        date,
        daySchedule.games.map((game) => game.gameId),
      );
      await this.cleanupRedisIfFinal(date);
    }

    const spanSeconds = ((Date.now() - startedAt) / 1000).toFixed(2);
    this.logger.log(
      `syncSchedule done window=${today}..${through} games=${totalGames} span=${spanSeconds}s`,
    );
  }

  /**
   * Seeds a season's schedule when the local copy is short of what the feed lists.
   *
   * A season that was only half-seeded still has rows, so "any rows at all" is
   * not enough to tell whether it is complete — and a half-seeded season syncs
   * quietly, covering the games it knows about and reporting success. Comparing
   * against the feed's own game count is the only way to catch that.
   *
   * Returns what it found either way, so a caller can report coverage rather than
   * assume it.
   */
  async ensureScheduleForSeason(
    season: string,
  ): Promise<{ expected: number; onFile: number; seeded: boolean }> {
    const leagueId = process.env.NBA_LEAGUE_ID || '00';
    const response = await this.nbaScheduleClient.fetchLeagueSchedule(season, leagueId);
    const expected = response.leagueSchedule.gameDates.reduce(
      (total, day) => total + day.games.length,
      0,
    );

    const [counted] = await this.database.db
      .select({ onFile: sql<number>`count(*)::int` })
      .from(scheduleGames)
      .innerJoin(scheduleDays, eq(scheduleGames.scheduleDayId, scheduleDays.id))
      .where(eq(scheduleDays.seasonYear, season));
    const onFile = Number(counted?.onFile ?? 0);

    if (onFile >= expected) {
      return { expected, onFile, seeded: false };
    }

    this.logger.log(
      `schedule short for season=${season} onFile=${onFile} expected=${expected}; seeding`,
    );
    await this.syncScheduleAll(season);
    return { expected, onFile, seeded: true };
  }

  /**
   * Seeds every day of a season's schedule.
   *
   * `season` defaults to the current one; a historical season can be passed to
   * seed the years before this feature existed, which is what a shot-zone
   * backfill needs — the sync walks games from this table, so a season with no
   * rows here has nothing to walk.
   */
  async syncScheduleAll(seasonOverride?: string) {
    const season = seasonOverride?.trim() || resolveCurrentSeason();
    const leagueId = process.env.NBA_LEAGUE_ID || '00';

    const startedAt = Date.now();
    this.logger.log(`syncScheduleAll start season=${season} league=${leagueId}`);

    const response = await this.nbaScheduleClient.fetchLeagueSchedule(season, leagueId);
    const allDays = response.leagueSchedule.gameDates;
    const totalGames = allDays.reduce((sum, d) => sum + d.games.length, 0);
    let processed = 0;

    for (const daySchedule of allDays) {
      const normalizedDate = this.normalizeGameDate(daySchedule.gameDate);
      if (!normalizedDate) {
        this.logger.warn(`syncScheduleAll skip invalid date=${daySchedule.gameDate}`);
        continue;
      }
      const dayPayload = {
        meta: response.meta,
        leagueSchedule: {
          seasonYear: response.leagueSchedule.seasonYear,
          leagueId: response.leagueSchedule.leagueId,
          gameDates: [daySchedule],
        },
      };

      const hash = this.hashPayload(dayPayload);
      const scheduleDay = await this.upsertScheduleDay(normalizedDate, response, hash);
      if (!scheduleDay.changed) {
        await this.cleanupRedisIfFinal(normalizedDate);
        continue;
      }

      await this.upsertScheduleGames(
        scheduleDay.id,
        normalizedDate,
        daySchedule.games,
        processed,
        totalGames,
      );
      processed += daySchedule.games.length;
      await this.cleanupStaleGames(
        scheduleDay.id,
        daySchedule.games.map((g) => g.gameId),
      );
      await this.syncLiveGamesToRedis(response);
      await this.saveRedisGameIds(
        normalizedDate,
        daySchedule.games.map((game) => game.gameId),
      );
      await this.cleanupRedisIfFinal(normalizedDate);
    }

    const spanSeconds = ((Date.now() - startedAt) / 1000).toFixed(2);
    this.logger.log(
      `syncScheduleAll done days=${allDays.length} games=${totalGames} span=${spanSeconds}s`,
    );
  }

  async syncScheduleAllForce() {
    const season = resolveCurrentSeason();
    const leagueId = process.env.NBA_LEAGUE_ID || '00';

    const startedAt = Date.now();
    this.logger.log(`syncScheduleAllForce start season=${season} league=${leagueId}`);

    const response = await this.nbaScheduleClient.fetchLeagueSchedule(season, leagueId);
    const allDays = response.leagueSchedule.gameDates;
    const totalGames = allDays.reduce((sum, d) => sum + d.games.length, 0);
    let processed = 0;

    for (const daySchedule of allDays) {
      const normalizedDate = this.normalizeGameDate(daySchedule.gameDate);
      if (!normalizedDate) {
        this.logger.warn(`syncScheduleAllForce skip invalid date=${daySchedule.gameDate}`);
        continue;
      }
      const scheduleDay = await this.upsertScheduleDay(normalizedDate, response, '');

      await this.upsertScheduleGames(
        scheduleDay.id,
        normalizedDate,
        daySchedule.games,
        processed,
        totalGames,
      );
      processed += daySchedule.games.length;
      await this.cleanupStaleGames(
        scheduleDay.id,
        daySchedule.games.map((g) => g.gameId),
      );
      await this.syncLiveGamesToRedis(response);
      await this.saveRedisGameIds(
        normalizedDate,
        daySchedule.games.map((game) => game.gameId),
      );
      await this.cleanupRedisIfFinal(normalizedDate);
    }

    const spanSeconds = ((Date.now() - startedAt) / 1000).toFixed(2);
    this.logger.log(
      `syncScheduleAllForce done days=${allDays.length} games=${totalGames} span=${spanSeconds}s`,
    );
  }

  private getTodayDateString() {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: this.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  }

  private hashPayload(payload: unknown) {
    const json = JSON.stringify(payload);
    return createHash('sha256').update(json).digest('hex');
  }

  private parseGameDate(date: string) {
    if (!date) {
      return null;
    }
    if (date.includes('T')) {
      const parsed = new Date(date);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed;
      }
    }

    const slashMatch = date.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2}):(\d{2}))?$/);
    if (slashMatch) {
      const [, month, day, year, hour = '00', minute = '00', second = '00'] = slashMatch;
      const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}`;
      const parsed = new Date(iso);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed;
      }
    }

    const ymdMatch = date.match(/^\d{4}-\d{2}-\d{2}$/);
    if (ymdMatch) {
      const parsed = new Date(`${date}T00:00:00`);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed;
      }
    }

    const parsed = new Date(date);
    if (Number.isNaN(parsed.getTime())) {
      this.logger.warn(`syncSchedule invalid gameDate=${date}`);
      return null;
    }
    return parsed;
  }

  private normalizeGameDate(date: string) {
    const slashMatch = date.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    if (slashMatch) {
      return `${slashMatch[3]}-${slashMatch[1]}-${slashMatch[2]}`;
    }
    const parsed = this.parseGameDate(date);
    if (!parsed) {
      return null;
    }
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: this.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(parsed);
  }

  private toDate(value: string | null) {
    if (!value) {
      return null;
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return null;
    }
    return parsed;
  }

  private async upsertScheduleDay(
    today: string,
    response: NbaScheduleResponse,
    hash: string,
  ): Promise<{ id: string; changed: boolean }> {
    const [existing] = await this.database.db
      .select({ id: scheduleDays.id, hash: scheduleDays.hash })
      .from(scheduleDays)
      .where(
        and(
          eq(scheduleDays.gameDate, today),
          eq(scheduleDays.seasonYear, response.leagueSchedule.seasonYear),
          eq(scheduleDays.leagueId, response.leagueSchedule.leagueId),
        ),
      );

    const metaTime = this.toDate(response.meta.time) ?? new Date();
    if (!existing) {
      const [created] = await this.database.db
        .insert(scheduleDays)
        .values({
          gameDate: today,
          seasonYear: response.leagueSchedule.seasonYear,
          leagueId: response.leagueSchedule.leagueId,
          metaVersion: response.meta.version,
          metaRequest: response.meta.request,
          metaTime,
          hash,
        })
        .returning({ id: scheduleDays.id });
      return { id: created.id, changed: true };
    }

    if (existing.hash === hash) {
      return { id: existing.id, changed: false };
    }

    const [updated] = await this.database.db
      .update(scheduleDays)
      .set({
        metaVersion: response.meta.version,
        metaRequest: response.meta.request,
        metaTime,
        hash,
      })
      .where(eq(scheduleDays.id, existing.id))
      .returning({ id: scheduleDays.id });
    return { id: updated.id, changed: true };
  }

  private async upsertScheduleGames(
    scheduleDayId: string,
    today: string,
    games: ScheduleGameInput[],
    processedOffset: number,
    totalGames: number,
  ) {
    const gameDate = today;

    for (const [i, game] of games.entries()) {
      const data = {
        scheduleDayId,
        gameId: game.gameId,
        gameDate,
        gameCode: game.gameCode,
        gameStatus: game.gameStatus,
        gameStatusText: game.gameStatusText,
        gameSequence: game.gameSequence,
        gameDateEst: this.toDate(game.gameDateEst),
        gameTimeEst: this.toDate(game.gameTimeEst),
        gameDateTimeEst: this.toDate(game.gameDateTimeEst),
        gameDateUTC: this.toDate(game.gameDateUTC),
        gameTimeUTC: this.toDate(game.gameTimeUTC),
        gameDateTimeUTC: this.toDate(game.gameDateTimeUTC),
        awayTeamTime: this.toDate(game.awayTeamTime),
        homeTeamTime: this.toDate(game.homeTeamTime),
        day: game.day,
        monthNum: game.monthNum,
        weekNumber: game.weekNumber,
        weekName: game.weekName,
        ifNecessary: game.ifNecessary,
        seriesGameNumber: game.seriesGameNumber,
        gameLabel: game.gameLabel,
        gameSubLabel: game.gameSubLabel,
        seriesText: game.seriesText,
        arenaName: game.arenaName,
        arenaState: game.arenaState,
        arenaCity: game.arenaCity,
        postponedStatus: game.postponedStatus,
        branchLink: game.branchLink,
        gameSubtype: game.gameSubtype,
        isNeutral: game.isNeutral,
        homeTeamId: game.homeTeam?.teamId ?? null,
        homeTeamName: game.homeTeam?.teamName ?? null,
        homeTeamCity: game.homeTeam?.teamCity ?? null,
        homeTeamTricode: game.homeTeam?.teamTricode ?? null,
        homeTeamSlug: game.homeTeam?.teamSlug ?? null,
        homeTeamWins: game.homeTeam?.wins ?? null,
        homeTeamLosses: game.homeTeam?.losses ?? null,
        homeTeamScore: game.homeTeam?.score ?? null,
        homeTeamSeed: game.homeTeam?.seed ?? null,
        awayTeamId: game.awayTeam?.teamId ?? null,
        awayTeamName: game.awayTeam?.teamName ?? null,
        awayTeamCity: game.awayTeam?.teamCity ?? null,
        awayTeamTricode: game.awayTeam?.teamTricode ?? null,
        awayTeamSlug: game.awayTeam?.teamSlug ?? null,
        awayTeamWins: game.awayTeam?.wins ?? null,
        awayTeamLosses: game.awayTeam?.losses ?? null,
        awayTeamScore: game.awayTeam?.score ?? null,
        awayTeamSeed: game.awayTeam?.seed ?? null,
      };

      const [scheduleGame] = await this.database.db
        .insert(scheduleGames)
        .values(data)
        .onConflictDoUpdate({ target: scheduleGames.gameId, set: data })
        .returning({ id: scheduleGames.id });

      await this.database.db
        .delete(schedulePointsLeaders)
        .where(eq(schedulePointsLeaders.scheduleGameId, scheduleGame.id));

      if (game.pointsLeaders?.length) {
        await this.database.db.insert(schedulePointsLeaders).values(
          game.pointsLeaders.map((leader) => ({
            scheduleGameId: scheduleGame.id,
            personId: leader.personId ?? null,
            firstName: leader.firstName ?? null,
            lastName: leader.lastName ?? null,
            teamId: leader.teamId ?? null,
            teamCity: leader.teamCity ?? null,
            teamName: leader.teamName ?? null,
            teamTricode: leader.teamTricode ?? null,
            points: leader.points ?? null,
          })),
        );
      }

      this.logger.log(
        `syncSchedule game=${game.gameId} home=${game.homeTeam?.teamTricode ?? '?'}@away=${game.awayTeam?.teamTricode ?? '?'} series="${game.seriesText || '-'}" [${processedOffset + i + 1}/${totalGames}]`,
      );
    }
  }

  private redisKey(date: string) {
    return `nba:schedule:${date}`;
  }

  private async cleanupStaleGames(scheduleDayId: string, currentGameIds: string[]) {
    const deleted = await this.database.db
      .delete(scheduleGames)
      .where(
        and(
          eq(scheduleGames.scheduleDayId, scheduleDayId),
          ne(scheduleGames.gameStatus, 3),
          currentGameIds.length ? notInArray(scheduleGames.gameId, currentGameIds) : undefined,
        ),
      )
      .returning({ id: scheduleGames.id });
    if (deleted.length > 0) {
      this.logger.log(`cleanupStaleGames removed=${deleted.length} stale games`);
    }
  }

  private async saveRedisGameIds(date: string, gameIds: string[]) {
    const client = this.redisService.getClient();
    await client.set(this.redisKey(date), JSON.stringify(gameIds));
  }

  private async cleanupRedisIfFinal(date: string) {
    const allFinal = await this.database.db
      .select({ gameStatus: scheduleGames.gameStatus })
      .from(scheduleGames)
      .where(eq(scheduleGames.gameDate, date));

    if (!allFinal.length) {
      return;
    }

    const isFinal = allFinal.every((game) => game.gameStatus === 3);
    if (isFinal) {
      await this.redisService.getClient().del(this.redisKey(date));
      this.logger.log(`syncSchedule redis cleared date=${date} final`);
    }
  }

  private async syncLiveGamesToRedis(response: NbaScheduleResponse) {
    const intervalMs = Number(process.env.NBA_LIVE_BOXSCORE_INTERVAL_MS || '120000');
    if (!intervalMs || intervalMs <= 0) {
      return;
    }

    const now = Date.now();
    const windowStart = now - 6 * 60 * 60 * 1000;
    const windowEnd = now + 24 * 60 * 60 * 1000;

    const client = this.redisService.getClient();
    const pipeline = client.pipeline();
    let added = 0;

    for (const dateGroup of response.leagueSchedule.gameDates) {
      for (const game of dateGroup.games) {
        if (!game.gameId) continue;

        const tipoff = this.parseGameDateTimeUtc(game.gameDateTimeUTC);
        if (!tipoff) continue;

        const tipoffMs = tipoff.getTime();
        if (tipoffMs < windowStart || tipoffMs > windowEnd) continue;

        pipeline.sadd('nba:live:games', game.gameId);
        pipeline.hset(`nba:live:meta:${game.gameId}`, {
          gameDateTimeUTC: game.gameDateTimeUTC || '',
          gameStatus: String(game.gameStatus),
        });
        added++;
      }
    }

    if (added > 0) {
      await pipeline.exec();
      await this.queueService.upsertCheckLiveBoxscoreScheduler(intervalMs);
      this.logger.log(`syncLiveGames added=${added} games`);
    } else {
      this.logger.log('syncLiveGames no games in window');
    }
  }

  private parseGameDateTimeUtc(value: string | null | undefined) {
    if (!value) {
      return null;
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      return null;
    }
    return parsed;
  }
}
