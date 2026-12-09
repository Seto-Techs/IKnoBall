import { describe, expect, it } from 'vitest';
import { syncWindowDates } from './schedule-sync.service';

describe('syncWindowDates', () => {
  it('refreshes today and the next six days', () => {
    const dates = syncWindowDates('2026-12-09');

    expect(dates).toEqual([
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
    ]);
  });

  it('keeps a future placeholder game like the NBA Cup final in the window', () => {
    // The Cup final is seeded in September with no teams and a midnight tip-off.
    // Syncing only "today" left it TBD until game day even though the feed had
    // resolved the matchup after the semifinals.
    expect(syncWindowDates('2026-12-09')).toContain('2026-12-11');
  });

  it('crosses a month boundary without skipping or repeating a day', () => {
    expect(syncWindowDates('2026-12-30')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
      '2027-01-04',
      '2027-01-05',
    ]);
  });
});
