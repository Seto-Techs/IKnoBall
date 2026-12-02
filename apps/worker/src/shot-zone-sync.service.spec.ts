import { describe, expect, it } from 'vitest';
import { shotZoneSeasons, statsTimeframeFor } from './shot-zone-sync.service';

/**
 * The season type comes from the game id prefix, which is the only place it is
 * recorded. Getting a prefix wrong does not fail loudly — it files a game's
 * shots under the wrong timeframe, where the endpoint will happily serve them as
 * a different season type — so the mapping is pinned here.
 */
describe('statsTimeframeFor', () => {
  it('maps each game id prefix to the timeframe the player tables use', () => {
    expect(statsTimeframeFor('0012600045')).toBe('ByYear-preseason');
    expect(statsTimeframeFor('0022500001')).toBe('ByYear-regular');
    expect(statsTimeframeFor('0042500001')).toBe('ByYear-playoffs');
  });

  it('files play-in games as playoffs', () => {
    // 005 is the play-in tournament, which counts towards a player's playoff
    // numbers rather than being a season type of its own.
    expect(statsTimeframeFor('0052500001')).toBe('ByYear-playoffs');
  });

  it('skips All-Star games rather than filing them anywhere', () => {
    // 003 and 006 are All-Star, which no player's season totals include. Null
    // means the game is marked done without storing anything for it.
    expect(statsTimeframeFor('0032500001')).toBeNull();
    expect(statsTimeframeFor('0062500001')).toBeNull();
  });

  it('skips an unrecognised prefix rather than defaulting to a season', () => {
    // Defaulting would be worse than skipping: it would invent regular-season
    // attempts for a game the feed has never described that way.
    expect(statsTimeframeFor('9992500001')).toBeNull();
  });
});

/**
 * The cron must keep *finished* seasons filled, not just the live one.
 *
 * Shot Chart draws its board from finished seasons only, and the attempt floor
 * is 500 — more than half a season's worth for most players. A pool built from
 * the live season alone is empty, so a deployment that only ever synced the
 * current year can publish no board at all. Pinned here because that failure is
 * silent: every log line says the sync is healthy.
 */
describe('shotZoneSeasons', () => {
  it('walks every season from the live one back to the CDN floor', () => {
    expect(shotZoneSeasons(new Date('2027-01-15T00:00:00Z'))).toEqual([
      '2026-27',
      '2025-26',
      '2024-25',
      '2023-24',
      '2022-23',
      '2021-22',
      '2020-21',
      '2019-20',
    ]);
  });

  it('stops at 2019-20, the oldest season the CDN serves', () => {
    // 2018-19 answers 403 for every game, so walking past it would only produce
    // failed fetches. The floor is the point, not an accident of the loop.
    const seasons = shotZoneSeasons(new Date('2027-01-15T00:00:00Z'));
    expect(seasons.at(-1)).toBe('2019-20');
    expect(seasons).not.toContain('2018-19');
  });

  it('moves with the calendar rollover, so the finished seasons are never stale', () => {
    // October 2027 is the start of 2027-28; the range shifts up with it.
    expect(shotZoneSeasons(new Date('2027-10-20T00:00:00Z')).slice(0, 3)).toEqual([
      '2027-28',
      '2026-27',
      '2025-26',
    ]);
  });

  it('crosses a decade boundary correctly', () => {
    expect(shotZoneSeasons(new Date('2030-11-05T00:00:00Z')).slice(0, 3)).toEqual([
      '2030-31',
      '2029-30',
      '2028-29',
    ]);
  });
});
