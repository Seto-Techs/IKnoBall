import {
  REVEAL_LADDER,
  bandOf,
  positionLabel,
  revealFor,
  type RevealRung,
} from './shotchart.service';

/**
 * The ladder's formatting, which is the only part of the game a player can be
 * handed the answer through. Every case below is one a wrong implementation
 * would pass silently:
 *
 *   - a rate printed exactly instead of banded (`3.0 rpg` rather than `2–4`)
 *   - a percentage printed as the stored fraction (`0.4%`)
 *   - a boundary value falling into the band below it (4.0 rpg reading `0–4`)
 *   - a hybrid position collapsed to one half, losing the other
 */
const dlo = {
  playerId: 'p',
  season: '2022-23',
  externalId: '1626156',
  name: "D'Angelo Russell",
  // Stored as fractions, as `player_season_stats` holds them.
  fgPct: 0.469,
  fg3Pct: 0.396,
  rpg: 3.028,
  ppg: 17.789,
  apg: 6.155,
  height: '6-3',
  position: 'G',
  team: 'Los Angeles Lakers',
};

const valueOf = (rung: RevealRung) => revealFor(rung, dlo)?.value;

describe('shot-chart reveal formatting', () => {
  it('prints the shooting line as percentages, to one decimal', () => {
    expect(valueOf('shooting')).toBe('46.9% · 39.6%');
  });

  it('bands the per-game rates instead of printing them exactly', () => {
    expect(valueOf('rpg')).toBe('2–4');
    expect(valueOf('ppg')).toBe('15–20');
    expect(valueOf('apg')).toBe('6–8');
  });

  it('prints the position as the site words it', () => {
    expect(valueOf('position')).toBe('Guard');
  });

  it('prints the club the season was played for', () => {
    expect(valueOf('team')).toBe('Los Angeles Lakers');
  });

  it('leaves no exact rate anywhere in the ladder', () => {
    const shown = (['shooting', 'ppg', 'position', 'rpg', 'team'] as const).map(valueOf).join(' ');
    expect(shown).not.toContain('3.028');
    expect(shown).not.toContain('17.789');
    expect(shown).not.toContain('6.155');
  });
});

describe('bandOf', () => {
  it('puts a value sitting on a boundary in the band above it', () => {
    // The bug this guards: `4.0 rpg` reading as `0–4` and reading as `4–8` are
    // both defensible, so the ladder and any offline measurement must agree.
    expect(bandOf(4, 4)).toBe('4–8');
    expect(bandOf(3.999, 4)).toBe('0–4');
    expect(bandOf(8, 4)).toBe('8–12');
    expect(bandOf(0, 4)).toBe('0–4');
  });

  it('spans the width it was given', () => {
    expect(bandOf(6.9, 1)).toBe('6–7');
    expect(bandOf(2.4, 2)).toBe('2–4');
    expect(bandOf(17.789, 5)).toBe('15–20');
  });
});

/**
 * The feed's position string is inconsistent — `G`, `F`, `C`, hybrids in either
 * order, and one plain `Guard` — so the ladder normalises it. A hybrid has to
 * keep both halves: collapsing `F-C` to `Center` would tell a reader less than
 * the data does.
 */
describe('positionLabel', () => {
  it('reads the plain positions', () => {
    expect(positionLabel('G')).toBe('Guard');
    expect(positionLabel('F')).toBe('Forward');
    expect(positionLabel('C')).toBe('Center');
  });

  it('keeps both halves of a hybrid', () => {
    expect(positionLabel('G-F')).toBe('Guard-Forward');
    expect(positionLabel('F-G')).toBe('Guard-Forward');
    expect(positionLabel('F-C')).toBe('Forward-Center');
    expect(positionLabel('C-F')).toBe('Forward-Center');
  });

  it('handles the feed inconsistency and a missing value', () => {
    // One row in the live import carries the word rather than the code.
    expect(positionLabel('Guard')).toBe('Guard');
    expect(positionLabel(null)).toBe('—');
    expect(positionLabel('')).toBe('—');
  });
});

/**
 * The ladder's shape, which is the thing that decides whether the game is
 * winnable. The shooting line is free because the chart already implies it, so
 * it is not one of the earned rungs.
 */
describe('shot-chart ladder', () => {
  it('earns five rungs, one per miss before the answer', () => {
    // Six guesses: five rungs and then the answer. Four rungs left the fifth
    // miss earning nothing, which is the bug this pins.
    expect(REVEAL_LADDER).toHaveLength(5);
    expect(REVEAL_LADDER).toEqual(['position', 'ppg', 'rpg', 'apg', 'team']);
  });

  it('puts position first and team last', () => {
    expect(REVEAL_LADDER[0]).toBe('position');
    expect(REVEAL_LADDER[REVEAL_LADDER.length - 1]).toBe('team');
  });

  it('does not spend a miss on the shooting line', () => {
    expect(REVEAL_LADDER).not.toContain('shooting');
  });
});
