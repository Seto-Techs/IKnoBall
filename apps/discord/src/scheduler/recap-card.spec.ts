import { describe, expect, it } from 'vitest';
import {
  CARD_WIDTH,
  MAX_ROWS,
  cardHeight,
  gradeLabel,
  recapField,
  renderRecapCard,
  shotChartField,
  type RecapCard,
  type RecapRow,
  type ShotChartRow,
} from './recap-card';

/**
 * The recap card's numbers, its text halves, and its render.
 *
 * The blocks come straight from the stored result, so the only thing derived here is the
 * words beside them — and those are the one place the card can quietly disagree with the
 * activity, which writes "Off by N" from the same grade.
 *
 * The render is pinned only as far as it can be pinned without pinning pixels: the width,
 * the height for a given row count, and the three-row cut. A layout change should not
 * have to rewrite this file; a change to how many rows are drawn should.
 */

function row(name: string, blocks: number): RecapRow {
  return { name, players: 6 - blocks, blocks, avatar: null };
}

function chartRow(name: string, guesses: number, solved = true): ShotChartRow {
  return { name, guesses, solved, avatar: null };
}

function card(rows: RecapRow[], chartRows: ShotChartRow[] | null = []): RecapCard {
  return {
    day: 'Thu 12 Nov',
    par: 2,
    played: rows.length,
    rows,
    yesterday: { from: { name: 'A', headshot: null }, to: { name: 'B', headshot: null } },
    today: { from: { name: 'C', headshot: null }, to: { name: 'D', headshot: null } },
    shotChart:
      chartRows === null
        ? null
        : {
            number: 1,
            season: '2022-23',
            answer: {
              name: 'Marcus Smart',
              teamAbbr: 'BOS',
              teamColor: '#007A33',
              headshot: null,
            },
            played: chartRows.length,
            solved: chartRows.filter((r) => r.solved).length,
            rows: chartRows,
          },
  };
}

describe('gradeLabel', () => {
  it('says Par on a full five', () => {
    expect(gradeLabel(5)).toBe('Par');
  });

  it('counts the blocks the player is missing', () => {
    expect(gradeLabel(4)).toBe('Off by 1');
    expect(gradeLabel(2)).toBe('Off by 3');
  });

  it('caps the wording at three, because the blocks have already said the rest', () => {
    expect(gradeLabel(1)).toBe('Off by 3+');
  });
});

describe('recapField', () => {
  const entry = (i: number, blocks = 5) => ({
    name: `Player ${i}`,
    players: 3,
    blocks,
    discordUserId: `d${i}`,
  });

  it('lists rows as mentions, with the grade words the card draws', () => {
    const value = recapField([entry(1), entry(2, 4)]);

    expect(value).toBe('1. <@d1> · 3 players · Par\n2. <@d2> · 3 players · Off by 1');
  });

  it('stops at the three-row cut the card draws', () => {
    const rows = Array.from({ length: 7 }, (_, i) => entry(i + 1));
    const lines = recapField(rows).split('\n');

    expect(lines).toHaveLength(MAX_ROWS);
    expect(lines.join('\n')).not.toContain(`${MAX_ROWS + 1}.`);
  });

  it('drops the plural for a single player', () => {
    expect(recapField([{ ...entry(1), players: 1 }])).toBe('1. <@d1> · 1 player · Par');
  });

  it('says so on a day nobody played, instead of leaving a blank field', () => {
    expect(recapField([])).toBe('*Nobody in this server played this one.*');
  });
});

describe('shotChartField', () => {
  const entry = (i: number, guesses: number, solved = true) => ({
    name: `Player ${i}`,
    guesses,
    solved,
    discordUserId: `d${i}`,
  });
  const input = (rows: ReturnType<typeof entry>[]) => ({
    season: '2022-23',
    answer: { name: 'Marcus Smart', teamAbbr: 'BOS' },
    rows,
  });

  it('leads with the answer, then the rows with the card’s words', () => {
    const value = shotChartField(input([entry(1, 1), entry(2, 3), entry(3, 6, false)]));

    expect(value).toBe(
      [
        'The answer was **Marcus Smart** — 2022-23 · BOS.',
        '1. <@d1> · 1 guess',
        '2. <@d2> · 3 guesses',
        '3. <@d3> · out of guesses',
      ].join('\n'),
    );
  });

  it('still prints the answer when nobody in the server played', () => {
    expect(shotChartField(input([]))).toBe(
      'The answer was **Marcus Smart** — 2022-23 · BOS. *Nobody in this server played it.*',
    );
  });

  it('drops the club when the season has no team row', () => {
    const value = shotChartField({ ...input([]), answer: { name: 'X', teamAbbr: null } });

    expect(value).toContain('**X** — 2022-23.');
  });

  it('stops at the three-row cut the card draws', () => {
    const rows = Array.from({ length: 7 }, (_, i) => entry(i + 1, 2));
    const lines = shotChartField(input(rows)).split('\n');

    expect(lines).toHaveLength(MAX_ROWS + 1); // the answer, then three rows
    expect(lines.join('\n')).not.toContain(`${MAX_ROWS + 1}.`);
  });
});

describe('cardHeight', () => {
  it('grows by one row per player above the floor', () => {
    expect(cardHeight(3) - cardHeight(2)).toBe(cardHeight(2) - cardHeight(1));
  });

  it('stops growing at the three-row cut', () => {
    expect(cardHeight(MAX_ROWS)).toBe(cardHeight(MAX_ROWS + 4));
  });

  it('keeps a body on a day nobody played, so the footer is not on top of the text', () => {
    expect(cardHeight(0)).toBe(cardHeight(1));
  });

  it('is shorter without the footer, which is absent before the next puzzle exists', () => {
    expect(cardHeight(MAX_ROWS, false)).toBeLessThan(cardHeight(MAX_ROWS, true));
  });

  it('stays on the 8px scale for every row count and both footer states', () => {
    for (let rows = 0; rows <= MAX_ROWS + 2; rows += 1) {
      expect(cardHeight(rows) % 8).toBe(0);
      expect(cardHeight(rows, false) % 8).toBe(0);
    }
    expect(CARD_WIDTH % 8).toBe(0);
  });
});

describe('renderRecapCard', () => {
  it('renders a PNG at the phone-first width', async () => {
    const png = await renderRecapCard(card([row('QA Five', 4)], [chartRow('QA Five', 2)]));
    const meta = await pngMetadata(png);

    expect(meta.format).toBe('png');
    expect(meta.width).toBe(CARD_WIDTH);
    expect(meta.height).toBe(cardHeight(1));
  }, 30_000);

  it('draws three rows of each game, not the whole server', async () => {
    const full = card(
      [1, 2, 3].map((n) => row(`P${n}`, 4)),
      [1, 2, 3].map((n) => chartRow(`P${n}`, n)),
    );
    const crowded = card(
      [1, 2, 3, 4, 5, 6, 7].map((n) => row(`P${n}`, 4)),
      [1, 2, 3, 4, 5, 6, 7].map((n) => chartRow(`P${n}`, n)),
    );

    expect((await pngMetadata(await renderRecapCard(full))).height).toBe(cardHeight(MAX_ROWS));
    // Seven played, three drawn: the cut hides the difference, so the card is the same.
    expect((await pngMetadata(await renderRecapCard(crowded))).height).toBe(cardHeight(MAX_ROWS));
  }, 60_000);

  it('draws a chart column on a day the chain went unplayed', async () => {
    const png = await renderRecapCard(card([], [chartRow('QA Seven', 1)]));
    const meta = await pngMetadata(png);

    // One row's worth of body, whichever column needs it.
    expect(meta.height).toBe(cardHeight(1));
  }, 30_000);

  it('still draws when no Shot Chart board was published', async () => {
    const png = await renderRecapCard(card([row('QA Five', 4)], null));
    const meta = await pngMetadata(png);

    expect(meta.format).toBe('png');
    expect(meta.width).toBe(CARD_WIDTH);
    expect(meta.height).toBe(cardHeight(1));
  }, 30_000);

  it('still draws a card on a day nobody played, with no par to print', async () => {
    const png = await renderRecapCard({ ...card([]), par: null, played: 0 });
    const meta = await pngMetadata(png);

    expect(meta.format).toBe('png');
    expect(meta.width).toBe(CARD_WIDTH);
    // A body is reserved for the "nobody played" line (see the `cardHeight` case), so the
    // footer is not drawn on top of it.
    expect(meta.height).toBe(cardHeight(0));
  }, 30_000);

  it('draws the day without a footer when the next puzzle is not published yet', async () => {
    const rows = [1, 2, 3].map((n) => row(`P${n}`, 4));
    const png = await renderRecapCard({ ...card(rows), played: 3, today: null });
    const meta = await pngMetadata(png);

    expect(meta.format).toBe('png');
    expect(meta.height).toBe(cardHeight(rows.length, false));
    expect(meta.height).toBeLessThan(cardHeight(rows.length));
  }, 30_000);
});

/** Width, height, and format without pulling sharp in at the top of the file. */
async function pngMetadata(png: Buffer) {
  const { default: sharp } = await import('sharp');
  const { width, height, format } = await sharp(png).metadata();
  return { width, height, format };
}
