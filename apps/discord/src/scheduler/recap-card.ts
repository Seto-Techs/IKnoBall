import './recap-fonts';

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { who } from '../leaderboard/leaderboard.embed';
import { FONT_FAMILIES } from './recap-fonts';

/**
 * The daily recap card: both games, one picture, two columns.
 *
 * Left is Lebronnect, right is Shot Chart. Each column owns its head, the board it was
 * played on, and its own three rows, so the eye reads *down* a column instead of
 * zig-zagging across rows. Only the card header and the footer span the width.
 *
 * Why an image and not an embed: the result a player wants to compare is a row — their
 * avatar beside their score — and Discord has no way to put an avatar beside text in an
 * embed. An image also survives being screenshotted and shared, which is the whole point
 * of a daily game.
 *
 * **608px, not 600.** Discord scales an embed image to the message width, so on a phone
 * the card is about 330px wide whatever it was rendered at. 608 is the width the layout
 * actually needs: 2 x 32 pad + 2 x 256 column + 32 gutter. A round 600 would have to
 * absorb 24px of slack somewhere, and the rule down the middle would land on 300 — off
 * the 8px scale everything else is on.
 *
 * **Every pad, margin and gap is a multiple of 8.** `space(n)` is the only way the layout
 * moves, and it throws on a value that would land off-grid, so `space(2.5)` cannot
 * quietly become 20px. The bands sum to the card height, which is why it is 504 and not
 * 500-something. Text baselines are the one thing off the scale: a glyph baseline is
 * typography, not spacing.
 *
 * Sharp + one SVG string, which is the same shape `sharp` already takes elsewhere in this
 * image, and it keeps the render dependency-free: no headless browser, no canvas build.
 * The catch is text, which libvips draws through fontconfig — see `recap-fonts.ts` for why
 * the first import line is load-bearing.
 *
 * Pure: buffers in, PNG out. No database, no HTTP, no clock, so the layout can be
 * rendered in a test and looked at.
 */

/* ── The scale ──────────────────────────────────────────────────────────── */

const UNIT = 8;

/** `n` steps of the scale. Refuses to return a value that is not a multiple of 8. */
function space(n: number): number {
  const px = n * UNIT;
  if (!Number.isInteger(px) || px % UNIT !== 0) {
    throw new Error(`space(${n}) is ${px}px, which is not a multiple of ${UNIT}`);
  }
  return px;
}

/**
 * The baseline of a line of type centred in a `height`-tall box starting at `top`.
 *
 * The one place a number is allowed off the scale: a glyph's baseline is typography.
 * The ratio centres caps optically rather than geometrically, as the shipped card did.
 */
const baselineIn = (top: number, height: number, fontSize: number): number =>
  top + height / 2 + fontSize * 0.36;

/** The nearest multiple of 8 — for anything laid out after a measured text run. */
const snap = (n: number): number => Math.round(n / UNIT) * UNIT;

/* ── Palette and type ───────────────────────────────────────────────────── */

const BG = '#FCF3DC';
const INK = '#20201E';
const NAVY = '#1C4188';
const MUTED = '#6E675C';
const LINE = '#E4DED4';
const EMPTY_BLOCK = '#C9C2B6';
const SOLVED = '#2E7D32';
const MISSED = '#A01C33';

/** The activity's own grade tones (`apps/activity/src/components/connect/parts.tsx`). */
const TONES: Record<number, string> = {
  5: '#FDB927',
  4: '#E05E36',
  3: '#8C301B',
  2: '#882233',
  1: '#5B5B57',
};

/* ── Geometry ───────────────────────────────────────────────────────────── */

/** Card width. See the header: the sum of the layout, not a round number. */
export const CARD_WIDTH = space(76); // 608
const PAD = space(4); // 32
const GUTTER = space(4); // 32
const COL = space(32); // 256
const LEFT = PAD; // 32
const RIGHT = PAD + COL + GUTTER; // 320

const WORDMARK_H = space(5); // 40
const LINE_H = space(2); // 16
const GAP = space(1); // 8
const GAP_L = space(2); // 16
const HEAD_H = space(3); // 24
const SUBJECT_H = space(7); // 56
const LABEL_H = space(3); // 24
const CHAIN_H = space(4); // 32
const PAD_BOTTOM = space(4); // 32

/** Row avatar: a 24px disc (`space(3)`), so its diameter sits on the scale, not its radius. */
const AVATAR_R = space(3) / 2; // 12

/** A row is pad / name line / gap / result line / pad, all on the scale. */
const ROW_PAD = GAP; // 8
const ROW_H = ROW_PAD + LINE_H + GAP + LINE_H + ROW_PAD; // 56

/** The two rules that bracket the body: a gap, the rule, a gap. */
const RULE_H = GAP_L * 2; // 32

/**
 * The board's cut. Three a side, like a podium — and the two games have to agree on it
 * because they sit side by side and read as one list.
 */
export const MAX_ROWS = 3;

/* ── Public shapes ──────────────────────────────────────────────────────── */

export interface RecapRow {
  name: string;
  /** Intermediaries the player named, which is what the row's subtitle says. */
  players: number;
  /**
   * The grade frozen on the result when it was written — 5 at par, one fewer per hop
   * over. Read from `mini_game_results.blocks` rather than recomputed from
   * `players`/`par`, because the activity draws that same stored column: a card that
   * derived its own would be a second copy of the rule, free to drift.
   */
  blocks: number;
  /** The player's Discord avatar, already fetched. Null draws initials instead. */
  avatar: Buffer | null;
}

export interface RecapPlayer {
  name: string;
  /** NBA headshot, already fetched. Null draws initials instead. */
  headshot: Buffer | null;
}

/** One Shot Chart row: how a member did on the day's board. */
export interface ShotChartRow {
  name: string;
  /** Guesses spent. At most six, and six-without-a-hit is a miss. */
  guesses: number;
  /** Whether one of those guesses was the answer. */
  solved: boolean;
  /** The player's Discord avatar, already fetched. Null draws initials instead. */
  avatar: Buffer | null;
}

/** The day's Shot Chart board and how the server did on it. */
export interface ShotChartRecap {
  /** The board's number, printed as `#12`. */
  number: number;
  /** The season the chart was drawn from — part of the answer, printed beside it. */
  season: string;
  /** The answer — the only fact a reader cannot infer from their own row. */
  answer: {
    name: string;
    /** The club he shot it for, or null when the season has no row. */
    teamAbbr: string | null;
    /** That club's colour, for the answer band. Falls back to navy. */
    teamColor: string | null;
    headshot: Buffer | null;
  };
  /** How many guild members opened the board, which may exceed the rows shown. */
  played: number;
  /** How many of them solved it, which may exceed the rows shown. */
  solved: number;
  /** Already ordered: solved first, fewest guesses first. Capped here. */
  rows: ShotChartRow[];
}

export interface RecapCard {
  /** The day the rows are for, as it should read on the card. */
  day: string;
  /**
   * Intermediaries on the shortest route, or null on a day nobody played.
   *
   * A day with no results has no par: the number is frozen on a result row, and the
   * activity only reveals it to someone who finished. Null drops it from the header
   * line rather than printing a guess.
   */
  par: number | null;
  /** Already ordered: closest to par first, then earliest submitted. Capped here. */
  rows: RecapRow[];
  /** How many played, which may exceed the rows shown. */
  played: number;
  /** The pair the rows are results for. */
  yesterday: { from: RecapPlayer; to: RecapPlayer };
  /**
   * The pair today's puzzle is about, or null when it has not been published yet.
   *
   * The board posts at midnight ET and the next day's puzzle row is only written on the
   * first request for it, so the footer is genuinely absent on a well-timed post. A null
   * here drops the footer rather than the card.
   */
  today: { from: RecapPlayer; to: RecapPlayer } | null;
  /**
   * The day's Shot Chart board, or null when no board was ever published for it.
   *
   * The board's row is written on the first request for it, so a date nobody anywhere
   * opened has no row and therefore no answer to print. Null draws the right column's
   * head with a line saying so rather than an empty column.
   *
   * **Only safe because of the clock.** The card posts at or after midnight ET, which is
   * exactly when the chart resets, so the answer it prints is for a board nobody can
   * still be playing. Post this earlier and the column spoils the day's puzzle.
   */
  shotChart: ShotChartRecap | null;
}

/* ── Text halves ────────────────────────────────────────────────────────── */

/**
 * `Par` / `Off by 2` / `Off by 3+` — `gradeLabel()` in the activity's parts.tsx, which
 * takes the same words from `players - par`. Derived from the blocks here because the
 * blocks are what the card already has: five is par, so every missing block is one hop.
 */
export function gradeLabel(blocks: number): string {
  const over = 5 - blocks;
  if (over <= 0) return 'Par';
  return over > 3 ? 'Off by 3+' : `Off by ${over}`;
}

/** One row of the recap, as the embed field needs it — the card's rows, minus pictures. */
export interface RecapFieldRow {
  name: string;
  players: number;
  blocks: number;
  discordUserId: string;
}

/**
 * The Lebronnect half of the recap embed, as text: the same three rows the card draws,
 * in the same order, with the same grade words — `renderRecapCard` and this read one day
 * object, so the picture and the text cannot disagree.
 *
 * Text as well as a picture because a card is a PNG: unsearchable, unreadable to a screen
 * reader, and gone if the render fails. This field is built before any image is fetched,
 * so that failure costs the picture only.
 *
 * A day nobody played gets a line rather than an empty field: an embed field with no
 * value is a blank band under the board, which reads as a rendering fault.
 */
export function recapField(rows: readonly RecapFieldRow[]): string {
  if (rows.length === 0) return '*Nobody in this server played this one.*';

  return rows
    .slice(0, MAX_ROWS)
    .map(
      (row, index) =>
        `${index + 1}. ${who(row)} · ${row.players} ${row.players === 1 ? 'player' : 'players'} · ${gradeLabel(row.blocks)}`,
    )
    .join('\n');
}

/** One Shot Chart row, as the embed field needs it. */
export interface ShotChartFieldRow {
  name: string;
  guesses: number;
  solved: boolean;
  discordUserId: string;
}

export interface ShotChartFieldInput {
  /** The season the chart was drawn from, which is part of the answer. */
  season: string;
  answer: { name: string; teamAbbr: string | null };
  rows: readonly ShotChartFieldRow[];
}

/** How a Shot Chart row's result reads, in the card's words and the field's. */
export function guessLabel(row: { guesses: number; solved: boolean }): string {
  if (!row.solved) return 'out of guesses';
  return row.guesses === 1 ? '1 guess' : `${row.guesses} guesses`;
}

/**
 * The Shot Chart half of the recap embed, as text.
 *
 * The answer leads because it is the one thing a reader cannot infer from their own row,
 * and it is the payoff of the game. Same three rows as the card, same words.
 */
export function shotChartField(input: ShotChartFieldInput): string {
  const team = input.answer.teamAbbr ? ` · ${input.answer.teamAbbr}` : '';
  const answer = `**${input.answer.name}** — ${input.season}${team}`;

  if (input.rows.length === 0) {
    return `The answer was ${answer}. *Nobody in this server played it.*`;
  }

  const rows = input.rows
    .slice(0, MAX_ROWS)
    .map((row, index) => `${index + 1}. ${who(row)} · ${guessLabel(row)}`);

  return [`The answer was ${answer}.`, ...rows].join('\n');
}

/* ── Drawing primitives ─────────────────────────────────────────────────── */

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A display name safe to draw.
 *
 * Poppins has no pictographs, so an emoji in a Discord display name renders as a box.
 * Dropping them keeps the row readable; the letters either side are what identifies the
 * player. Combining marks are kept — `Jokić` and `Dončić` need them.
 */
function drawable(name: string): string {
  const cleaned = name
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{So}\p{Cs}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Player';
}

/** Up to two letters, for the circle drawn when there is no picture. */
function initials(name: string): string {
  const words = drawable(name).split(' ').filter(Boolean);
  if (words.length === 0) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[words.length - 1][0]).toUpperCase();
}

let uid = 0;
/** A circular image, or a circle with initials when there is nothing to draw. */
function circle(image: Buffer | null, name: string, cx: number, cy: number, r: number): string {
  if (!image) {
    return [
      `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${NAVY}"/>`,
      `<text x="${cx}" y="${cy + r * 0.34}" text-anchor="middle" font-family="${FONT_FAMILIES.semibold}" font-size="${(r * 0.9).toFixed(1)}" fill="${BG}">${esc(initials(name))}</text>`,
    ].join('');
  }

  const id = `c${(uid += 1)}`;
  return [
    `<defs><clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath></defs>`,
    `<image href="data:image/png;base64,${image.toString('base64')}" x="${cx - r}" y="${cy - r}" width="${2 * r}" height="${2 * r}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${id})"/>`,
  ].join('');
}

const measureCache = new Map<string, number>();
/**
 * Real ink width of a string, measured once and scaled.
 *
 * Font metrics are linear in size, so one 100px render answers every size. The card
 * needs this twice: a row must shrink a long handle rather than overflow its column, and
 * anything that follows a measured run — the arrow, the second headshot — has to know
 * where that run ended.
 */
async function textWidth(text: string, family: string, size: number): Promise<number> {
  const key = `${family}|${text}`;
  let at100 = measureCache.get(key);
  if (at100 === undefined) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2600" height="220"><text x="40" y="160" font-family="${family}" font-size="100" fill="#000">${esc(text)}</text></svg>`;
    const { info } = await sharp(Buffer.from(svg))
      .trim({ threshold: 10 })
      .png()
      .toBuffer({ resolveWithObject: true });
    at100 = info.width;
    measureCache.set(key, at100);
  }
  return (at100 * size) / 100;
}

/** The largest size at or below `start` at which the name fits `maxW`. */
async function fitText(
  text: string,
  family: string,
  maxW: number,
  start: number,
  floor: number,
): Promise<number> {
  let size = start;
  while ((await textWidth(text, family, size)) > maxW && size > floor) size -= 0.5;
  return size;
}

/** The shipped ink wordmark, whose O is the ball, so there is no separate mark. */
async function wordmark(): Promise<string> {
  const svg = await readFile(
    join(__dirname, '..', '..', 'assets', 'brand', 'iknoball-ink.svg'),
    'utf8',
  );
  return svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
}

/** A small caps label, its baseline `space(2)` into the band. */
function label(
  text: string,
  x: number,
  bandTop: number,
  anchor: 'start' | 'end' = 'start',
): string {
  return `<text x="${x}" y="${bandTop + space(2)}" text-anchor="${anchor}" font-family="${FONT_FAMILIES.semibold}" font-size="9" letter-spacing="2" fill="${MUTED}">${esc(text)}</text>`;
}

/** Five grade blocks, 16px each on an 8px gap: 112px wide. */
const BLOCKS_W = 5 * space(2) + 4 * GAP;
function blocks(filled: number, x: number, lineTop: number): string {
  const tone = TONES[filled] ?? TONES[1];
  const size = space(2);
  let out = '';
  for (let s = 0; s < 5; s += 1) {
    const on = s < filled;
    out += `<rect x="${x + s * (size + GAP)}" y="${lineTop}" width="${size}" height="${size}" rx="4" fill="${on ? tone : 'none'}" stroke="${on ? tone : EMPTY_BLOCK}" stroke-width="1.3"/>`;
  }
  return out;
}

/** A tick or a cross in a filled disc — the result at a glance. */
function verdict(solved: boolean, cx: number, cy: number, r: number): string {
  if (solved) {
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${SOLVED}"/><path d="M${cx - r * 0.4} ${cy} l${r * 0.3} ${r * 0.3} l${r * 0.56} -${r * 0.58}" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${MISSED}"/><path d="M${cx - r * 0.34} ${cy - r * 0.34} l${r * 0.68} ${r * 0.68} M${cx + r * 0.34} ${cy - r * 0.34} l-${r * 0.68} ${r * 0.68}" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round"/>`;
}

/**
 * Where a name starts beside a disc, and where that disc ends.
 *
 * `centerX + radius` is the disc's edge, so the `gap` is clear space. This exists
 * because the shipped card got it wrong in one place — it used `pad + radius + gap`,
 * which put the first glyph *inside* the circle — and a shared helper is the only way to
 * stop that being reintroduced one call site at a time.
 */
function nameAfterDisc(
  centerX: number,
  radius: number,
  gap = GAP,
): { nameX: number; discRight: number } {
  return { nameX: centerX + radius + gap, discRight: centerX + radius };
}

/* ── Height ─────────────────────────────────────────────────────────────── */

/** The fixed bands above the rows: pad, wordmark, date line, gap, rule, gap, head, gap, subject, gap. */
const HEAD_TOP = PAD + WORDMARK_H + LINE_H + GAP; // 96, where the first rule sits
const HEAD_BLOCK = GAP_L + HEAD_H + GAP + SUBJECT_H + GAP_L; // 120
const FOOTER_H = LABEL_H + CHAIN_H; // 56

/**
 * Card height for a given row count, so callers can sanity-check a render.
 *
 * Zero rows still reserves one row's worth of body: a day nobody played draws the line
 * that says so in that space, and a card that shrank to its header would put the footer
 * through the text.
 *
 * `footer` is whether today's chain is drawn at all. It is absent on a post that lands
 * before the next day's puzzle row exists — see `RecapCard.today`.
 */
export function cardHeight(rowCount: number, footer = true): number {
  const shown = Math.max(1, Math.min(rowCount, MAX_ROWS));
  return HEAD_TOP + HEAD_BLOCK + shown * ROW_H + RULE_H + (footer ? FOOTER_H : 0) + PAD_BOTTOM;
}

/* ── The render ─────────────────────────────────────────────────────────── */

/** Render the card. Throws only if sharp or the fonts are unusable. */
export async function renderRecapCard(card: RecapCard): Promise<Buffer> {
  const chainRows = card.rows.slice(0, MAX_ROWS);
  const chartRows = card.shotChart?.rows.slice(0, MAX_ROWS) ?? [];
  const shownRows = Math.max(1, chainRows.length, chartRows.length);
  const height = cardHeight(Math.max(chainRows.length, chartRows.length), card.today !== null);

  const parts: string[] = [];
  let y = PAD;

  /* ── Card header: the wordmark, then the day ─────────────────────────── */
  // The wordmark's viewBox starts at (-34,-14); the translate cancels that before the
  // scale, so the glyphs sit exactly at PAD.
  parts.push(
    `<g transform="translate(${PAD} ${y}) scale(${(WORDMARK_H / 128).toFixed(5)}) translate(34 14)">${await wordmark()}</g>`,
  );
  y += WORDMARK_H;
  parts.push(
    `<text x="${PAD}" y="${y + 12}" font-family="${FONT_FAMILIES.medium}" font-size="12" fill="${MUTED}">${esc(`Daily recap \u00b7 ${card.day} \u00b7 top ${MAX_ROWS}`)}</text>`,
  );
  y += LINE_H;
  y += GAP;
  parts.push(`<line x1="${PAD}" y1="${y}" x2="${CARD_WIDTH - PAD}" y2="${y}" stroke="${LINE}"/>`);
  y += GAP_L;

  /* ── Column heads ────────────────────────────────────────────────────── */
  const headY = y;
  parts.push(
    label('LEBRONNECT', LEFT, headY),
    label(
      card.par === null ? `${card.played} PLAYED` : `PAR ${card.par}`,
      LEFT + COL,
      headY,
      'end',
    ),
    label(card.shotChart ? `SHOT CHART #${card.shotChart.number}` : 'SHOT CHART', RIGHT, headY),
    // No board and no players are different facts: one is "nobody opened it", the other
    // is "there was nothing to open". The body line says which, so the head only carries
    // the tally when there is one.
    label(
      !card.shotChart
        ? ''
        : card.shotChart.played === 0
          ? 'NOBODY PLAYED'
          : `${card.shotChart.solved} OF ${card.shotChart.played} SOLVED`,
      RIGHT + COL,
      headY,
      'end',
    ),
  );
  y += HEAD_H;
  y += GAP;

  /* ── Left column: yesterday's chain, then three rows ─────────────────── */
  const subjectY = y;
  const chainR = space(2); // 16
  const chainNameSize = 13;
  const arrowW = space(3);
  const chainCy = subjectY + SUBJECT_H / 2;
  const chainACx = LEFT + chainR;
  const chainANameX = nameAfterDisc(chainACx, chainR).nameX;
  const chainAW = await textWidth(
    drawable(card.yesterday.from.name),
    FONT_FAMILIES.condensed,
    chainNameSize,
  );
  const chainBCx = chainANameX + snap(chainAW) + arrowW + chainR;
  parts.push(
    circle(card.yesterday.from.headshot, card.yesterday.from.name, chainACx, chainCy, chainR),
    circle(card.yesterday.to.headshot, card.yesterday.to.name, chainBCx, chainCy, chainR),
    `<text x="${chainANameX}" y="${chainCy + chainNameSize * 0.36}" font-family="${FONT_FAMILIES.condensed}" font-size="${chainNameSize}" fill="${NAVY}">${esc(drawable(card.yesterday.from.name))}</text>`,
    `<text x="${nameAfterDisc(chainBCx, chainR).nameX}" y="${chainCy + chainNameSize * 0.36}" font-family="${FONT_FAMILIES.condensed}" font-size="${chainNameSize}" fill="${NAVY}">${esc(drawable(card.yesterday.to.name))}</text>`,
    `<path d="M${chainANameX + snap(chainAW) + GAP} ${chainCy} H${chainBCx - chainR - GAP}" stroke="${MUTED}" stroke-width="1.8"/>`,
    `<path d="M${chainBCx - chainR - GAP_L} ${chainCy - 3.5} l6 3.5 l-6 3.5" fill="none" stroke="${MUTED}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  );
  y += SUBJECT_H;
  y += GAP_L;

  const rowTop = y;
  if (chainRows.length === 0) {
    parts.push(
      `<text x="${LEFT}" y="${baselineIn(rowTop + ROW_PAD, LINE_H, 11)}" font-family="${FONT_FAMILIES.regular}" font-size="11" fill="${MUTED}">Nobody in this server played it.</text>`,
    );
  }
  for (const [i, row] of chainRows.entries()) {
    const bandTop = rowTop + i * ROW_H;
    const line1 = bandTop + ROW_PAD;
    const line2 = line1 + LINE_H + GAP;
    const nameSize = await fitText(
      drawable(row.name),
      FONT_FAMILIES.semibold,
      COL - space(5),
      14,
      10,
    );
    const blocksX = LEFT + space(4);
    parts.push(
      circle(row.avatar, row.name, LEFT + AVATAR_R, bandTop + ROW_H / 2, AVATAR_R),
      `<text x="${LEFT + space(4)}" y="${baselineIn(line1, LINE_H, nameSize)}" font-family="${FONT_FAMILIES.semibold}" font-size="${nameSize}" fill="${INK}">${esc(drawable(row.name))}</text>`,
      blocks(row.blocks, blocksX, line2),
      `<text x="${blocksX + BLOCKS_W + GAP}" y="${baselineIn(line2, LINE_H, 9.5)}" font-family="${FONT_FAMILIES.regular}" font-size="9.5" fill="${MUTED}">${esc(gradeLabel(row.blocks))}</text>`,
    );
  }
  y = rowTop + shownRows * ROW_H;
  const leftEnd = y;

  /* ── Right column: the answer, then three rows ───────────────────────── */
  let ry = subjectY;
  if (card.shotChart) {
    const answer = card.shotChart.answer;
    const bandColor = answer.teamColor ?? NAVY;
    const answerNameX = nameAfterDisc(RIGHT + space(3), space(2), GAP_L).nameX;
    const answerSize = await fitText(
      drawable(answer.name),
      FONT_FAMILIES.semibold,
      COL - space(7),
      16,
      11,
    );
    const eyebrow = ['THE ANSWER', answer.teamAbbr, card.shotChart.season]
      .filter(Boolean)
      .join(' \u00b7 ');
    parts.push(
      `<rect x="${RIGHT}" y="${ry}" width="${COL}" height="${SUBJECT_H}" rx="${space(1)}" fill="${bandColor}"/>`,
      circle(answer.headshot, answer.name, RIGHT + space(3), ry + SUBJECT_H / 2, space(2)),
      `<text x="${answerNameX}" y="${baselineIn(ry + GAP, LINE_H, 7.5)}" font-family="${FONT_FAMILIES.semibold}" font-size="7.5" letter-spacing="1.2" fill="#FFFFFF" opacity="0.82">${esc(eyebrow)}</text>`,
      `<text x="${answerNameX}" y="${baselineIn(ry + space(3), LINE_H, answerSize)}" font-family="${FONT_FAMILIES.semibold}" font-size="${answerSize}" fill="#FFFFFF">${esc(drawable(answer.name))}</text>`,
    );
  }

  ry += SUBJECT_H;
  ry += GAP_L;

  if (!card.shotChart || chartRows.length === 0) {
    parts.push(
      `<text x="${RIGHT}" y="${baselineIn(ry + ROW_PAD, LINE_H, 11)}" font-family="${FONT_FAMILIES.regular}" font-size="11" fill="${MUTED}">${card.shotChart ? 'Nobody in this server played it.' : 'No board was published.'}</text>`,
    );
  }
  for (const [i, row] of chartRows.entries()) {
    const bandTop = ry + i * ROW_H;
    const line1 = bandTop + ROW_PAD;
    const line2 = line1 + LINE_H + GAP;
    const nameSize = await fitText(
      drawable(row.name),
      FONT_FAMILIES.semibold,
      COL - space(5),
      14,
      10,
    );
    const discR = GAP;
    const discCx = RIGHT + space(4) + discR;
    parts.push(
      circle(row.avatar, row.name, RIGHT + AVATAR_R, bandTop + ROW_H / 2, AVATAR_R),
      `<text x="${RIGHT + space(4)}" y="${baselineIn(line1, LINE_H, nameSize)}" font-family="${FONT_FAMILIES.semibold}" font-size="${nameSize}" fill="${INK}">${esc(drawable(row.name))}</text>`,
      verdict(row.solved, discCx, line2 + discR, discR),
      `<text x="${discCx + discR + GAP}" y="${baselineIn(line2, LINE_H, 9.5)}" font-family="${FONT_FAMILIES.regular}" font-size="9.5" fill="${row.solved ? MUTED : MISSED}">${esc(guessLabel(row))}</text>`,
    );
  }
  ry += shownRows * ROW_H;
  y = Math.max(leftEnd, ry);

  /* ── The rule under the body, split by the column rule ───────────────── */
  parts.push(
    `<line x1="${LEFT + COL + GUTTER / 2}" y1="${snap(headY - GAP)}" x2="${LEFT + COL + GUTTER / 2}" y2="${snap(y - GAP)}" stroke="${LINE}"/>`,
  );
  y += GAP_L;
  parts.push(`<line x1="${PAD}" y1="${y}" x2="${CARD_WIDTH - PAD}" y2="${y}" stroke="${LINE}"/>`);
  y += GAP_L;

  /* ── Footer: today's chain ───────────────────────────────────────────── */
  if (card.today) {
    parts.push(
      `<text x="${PAD}" y="${y + space(2)}" font-family="${FONT_FAMILIES.semibold}" font-size="9" letter-spacing="2" fill="${MUTED}">${esc("TODAY'S CHAIN")}</text>`,
    );
    y += LABEL_H;

    const todayR = space(2);
    const todayNameSize = 20;
    const todayACx = PAD + todayR;
    const todayANameX = nameAfterDisc(todayACx, todayR).nameX;
    const todayAW = await textWidth(
      drawable(card.today.from.name),
      FONT_FAMILIES.condensed,
      todayNameSize,
    );
    const todayBCx = todayANameX + snap(todayAW) + space(3) + todayR;
    parts.push(
      circle(card.today.from.headshot, card.today.from.name, todayACx, y + todayR, todayR),
      `<text x="${todayANameX}" y="${y + todayR + todayNameSize * 0.36}" font-family="${FONT_FAMILIES.condensed}" font-size="${todayNameSize}" fill="${NAVY}">${esc(drawable(card.today.from.name))}</text>`,
      `<path d="M${todayANameX + snap(todayAW) + GAP} ${y + todayR} H${todayBCx - todayR - GAP}" stroke="${MUTED}" stroke-width="2"/>`,
      `<path d="M${todayBCx - todayR - GAP_L} ${y + todayR - 4} l6 4 l-6 4" fill="none" stroke="${MUTED}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
      circle(card.today.to.headshot, card.today.to.name, todayBCx, y + todayR, todayR),
      `<text x="${nameAfterDisc(todayBCx, todayR).nameX}" y="${y + todayR + todayNameSize * 0.36}" font-family="${FONT_FAMILIES.condensed}" font-size="${todayNameSize}" fill="${NAVY}">${esc(drawable(card.today.to.name))}</text>`,
    );
    y += CHAIN_H;
  }

  return sharp(
    Buffer.from(
      [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${height}" viewBox="0 0 ${CARD_WIDTH} ${height}">`,
        `<rect width="${CARD_WIDTH}" height="${height}" fill="${BG}"/>`,
        parts.join('\n'),
        '</svg>',
      ].join('\n'),
    ),
  )
    .png({ compressionLevel: 9 })
    .toBuffer();
}
