import {
  COURT,
  CORNER_JOIN_Y,
  SHOT_ZONE_DEFINITIONS,
  type ShotZoneDefinition,
  type ShotZoneId,
} from './index.js';

/**
 * The drawing half of the shot-zone taxonomy.
 *
 * What a zone *means* and which zone an attempt belongs to live in `index.ts`,
 * because the worker has to classify shots with the same rules a chart draws.
 * This module only adds the geometry: the outlines the fills are painted with,
 * and where each zone's numbers sit. Nothing here decides a zone's boundaries,
 * so the picture cannot disagree with the tallies.
 *
 * It is a separate entry rather than part of the package's main export because
 * two callers draw the chart — the site and the Discord Activity — and a third
 * only classifies shots. Keeping the outlines out of `index.ts` means the
 * worker never loads them, and the two charts cannot drift apart.
 *
 * Coordinates are the shared frame — tenths of a foot, rim centre at the origin,
 * +x to the shooter's right, +y towards half court.
 */

// Re-exported so callers can get the whole taxonomy from one place.
export {
  COURT,
  CORNER_JOIN_Y,
  SHOT_ZONE_DEFINITIONS,
  SHOT_ZONE_IDS,
  tallyByZone,
  zoneFor,
  type Attempt,
  type ShotZoneDefinition,
  type ShotZoneGroup,
  type ShotZoneId,
  type ZoneTally,
} from './index.js';

/** A tally row, named for the chart's point of view. */
export type { ZoneTally as ZoneStat } from './index.js';

/** A point in court coordinates. */
export type Point = readonly [number, number];

/** How a zone's numbers are drawn. */
interface ZoneGeometry {
  /** The zone's region, as one or more closed rings, for the chart's fills. */
  outline: readonly (readonly Point[])[];
  /**
   * Where the chart drops the zone's numbers. More than one point for a zone
   * that spans both sides of the floor, so neither side reads as unlabelled.
   */
  labelAt: readonly Point[];
  /**
   * Degrees to rotate the label. The corner strips are only 3 ft wide, so their
   * numbers run along the strip instead of across it.
   */
  labelRotation?: number;
  /**
   * How the two numbers are set. `stacked` puts the percentage under the
   * made/attempted; `inline` runs them along one line, which is what fits in a
   * rotated corner strip or the restricted area.
   */
  labelLayout?: 'stacked' | 'inline';
}

/** A zone's definition from the shared taxonomy, plus how to draw it. */
export interface ShotZone extends ShotZoneDefinition, ZoneGeometry {}

function degrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

/** Where the arc crosses the free-throw line, so the baseline mid stops here. */
const ARC_AT_FREE_THROW_Y = Math.sqrt(COURT.threeRadius ** 2 - COURT.freeThrowLineY ** 2);

/** The arc's angle at the corner join, and at the free-throw line. */
const CORNER_JOIN_ANGLE = degrees(Math.atan2(COURT.cornerThreeX, CORNER_JOIN_Y));
const FREE_THROW_ANGLE = degrees(Math.atan2(ARC_AT_FREE_THROW_Y, COURT.freeThrowLineY));

/** Where the deep-three circle leaves through the sideline, which caps the wing. */
const DEEP_AT_SIDELINE_Y = Math.sqrt(COURT.deepThreeRadius ** 2 - COURT.halfWidth ** 2);
const DEEP_AT_SIDELINE_ANGLE = degrees(Math.atan2(COURT.halfWidth, DEEP_AT_SIDELINE_Y));

/** Points along an arc of `radius`, between two angles from the rim. */
function arc(radius: number, fromAngle: number, toAngle: number, step = 3): Point[] {
  const steps = Math.max(2, Math.ceil(Math.abs(toAngle - fromAngle) / step));
  const points: Point[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = ((fromAngle + ((toAngle - fromAngle) * i) / steps) * Math.PI) / 180;
    points.push([radius * Math.sin(angle), radius * Math.cos(angle)]);
  }
  return points;
}

/** An annular sector between two angles from the rim, as one closed ring. */
function arcBand(
  innerRadius: number,
  outerRadius: number,
  fromAngle: number,
  toAngle: number,
): Point[] {
  return [...arc(innerRadius, fromAngle, toAngle), ...arc(outerRadius, toAngle, fromAngle)];
}

/** Mirrors a ring across the centre line. */
function mirror(ring: readonly Point[]): Point[] {
  return ring.map(([x, y]) => [-x, y] as Point);
}

function round(value: number): number {
  return Math.round(value * 10) / 10;
}

const PAINT_RING: Point[] = [
  [-COURT.paintHalfWidth, -COURT.rimToBaseline],
  [COURT.paintHalfWidth, -COURT.rimToBaseline],
  [COURT.paintHalfWidth, COURT.freeThrowLineY],
  [-COURT.paintHalfWidth, COURT.freeThrowLineY],
];

/**
 * The lane, with the restricted area cut out of it. The two rings are filled
 * with the even-odd rule, so the paint's own fill cannot cover the restricted
 * area's — without the hole, whichever zone is painted later wins and the rim
 * zone would never show its colour.
 */
const PAINT_OUTLINE: readonly Point[][] = [PAINT_RING, arc(COURT.restrictedRadius, -180, 180, 6)];

/** The right half of the baseline mid-range: lane edge, baseline, corner, arc. */
const BASELINE_MID_RIGHT: Point[] = [
  [COURT.paintHalfWidth, -COURT.rimToBaseline],
  [COURT.cornerThreeX, -COURT.rimToBaseline],
  [COURT.cornerThreeX, CORNER_JOIN_Y],
  ...arc(COURT.threeRadius, CORNER_JOIN_ANGLE, FREE_THROW_ANGLE),
  [COURT.paintHalfWidth, COURT.freeThrowLineY],
];

/**
 * The right half of the mid-range above the free-throw line. It runs all the way
 * to the centre line, because the taxonomy has no separate top-of-the-key two:
 * folding that strip in keeps the partition gap-free instead of leaving a wedge
 * of floor belonging to no zone.
 */
const ELBOW_MID_RIGHT: Point[] = [
  [ARC_AT_FREE_THROW_Y, COURT.freeThrowLineY],
  ...arc(COURT.threeRadius, FREE_THROW_ANGLE, 0),
  [0, COURT.freeThrowLineY],
];

/** The right corner three: the straight corner strip, out to the sideline. */
const CORNER_THREE_RIGHT: Point[] = [
  [COURT.cornerThreeX, -COURT.rimToBaseline],
  [COURT.halfWidth, -COURT.rimToBaseline],
  [COURT.halfWidth, CORNER_JOIN_Y],
  [COURT.cornerThreeX, CORNER_JOIN_Y],
];

/**
 * The right wing: everything past the arc from the top of the key out to the
 * corner, capped by the deep-three circle and the sideline. The corner strip
 * stays clear because the ring's inner edge stops at the corner join.
 */
const WING_THREE_RIGHT: Point[] = [
  ...arc(COURT.threeRadius, COURT.topOfKeyAngle, CORNER_JOIN_ANGLE),
  [COURT.halfWidth, CORNER_JOIN_Y],
  [COURT.halfWidth, DEEP_AT_SIDELINE_Y],
  ...arc(COURT.deepThreeRadius, DEEP_AT_SIDELINE_ANGLE, COURT.topOfKeyAngle),
];

/** Everything past the deep-three circle, out to half court. */
const DEEP_THREE_RING: Point[] = [
  [COURT.halfWidth, DEEP_AT_SIDELINE_Y],
  [COURT.halfWidth, COURT.halfCourtY],
  [-COURT.halfWidth, COURT.halfCourtY],
  [-COURT.halfWidth, DEEP_AT_SIDELINE_Y],
  ...arc(COURT.deepThreeRadius, -DEEP_AT_SIDELINE_ANGLE, DEEP_AT_SIDELINE_ANGLE),
];

/**
 * How to draw each zone. The restricted area's label is stacked like every other
 * zone but set smaller, because the circle is only 8 ft across and three numbers
 * on one line would run edge to edge through its arc. The paint's label sits high
 * in the lane and the wings' out past the three-point arc, both so the numbers
 * clear the painted arcs that cut across those zones.
 */
const ZONE_GEOMETRY: Readonly<Record<ShotZoneId, ZoneGeometry>> = {
  restrictedArea: {
    outline: [arc(COURT.restrictedRadius, -180, 180, 6)],
    // Centred in the free space inside the circle: the rim and backboard take
    // the bottom of it, so the block sits above them and clears the arc above.
    //
    // Set at the same type size as every other zone. The circle is the tightest
    // zone on the chart, so the block sits high enough that its widest line
    // clears the arc — a smaller type here made the busiest zone the hardest one
    // to read.
    labelAt: [[0, 25]],
  },
  paint: {
    outline: PAINT_OUTLINE,
    // High in the lane: the free-throw circle's lower arc cuts across the lane
    // at this height, and the block's bottom line has to stay clear of it.
    labelAt: [[0, 103]],
  },
  baselineMidLeft: {
    outline: [mirror(BASELINE_MID_RIGHT)],
    labelAt: [[-140, 50]],
  },
  baselineMidRight: {
    outline: [BASELINE_MID_RIGHT],
    labelAt: [[140, 50]],
  },
  elbowMidLeft: {
    outline: [mirror(ELBOW_MID_RIGHT)],
    labelAt: [[-88, 175]],
  },
  elbowMidRight: {
    outline: [ELBOW_MID_RIGHT],
    labelAt: [[88, 175]],
  },
  cornerThreeLeft: {
    outline: [mirror(CORNER_THREE_RIGHT)],
    labelAt: [[-235, 20]],
    labelRotation: -90,
    labelLayout: 'inline',
  },
  cornerThreeRight: {
    outline: [CORNER_THREE_RIGHT],
    labelAt: [[235, 20]],
    labelRotation: 90,
    labelLayout: 'inline',
  },
  wingThreeLeft: {
    outline: [mirror(WING_THREE_RIGHT)],
    // Pushed out past the arc, which otherwise cuts through the numbers.
    labelAt: [[-184, 195]],
  },
  wingThreeRight: {
    outline: [WING_THREE_RIGHT],
    labelAt: [[184, 195]],
  },
  topOfKeyThree: {
    outline: [
      arcBand(COURT.threeRadius, COURT.deepThreeRadius, -COURT.topOfKeyAngle, COURT.topOfKeyAngle),
    ],
    labelAt: [[0, 268]],
  },
  deepThree: {
    outline: [DEEP_THREE_RING],
    labelAt: [[0, 335]],
  },
};

/**
 * The zones, in the order the taxonomy lists them, each paired with its
 * geometry. Built by merging rather than hand-written so a zone added to the
 * taxonomy fails loudly here until it is given an outline, instead of silently
 * going missing from the chart.
 */
export const ZONES: readonly ShotZone[] = SHOT_ZONE_DEFINITIONS.map((definition) => ({
  ...definition,
  ...ZONE_GEOMETRY[definition.id],
}));

/** Each zone's boundary in plain words, keyed by id. */
export const ZONE_RULES: Readonly<Record<ShotZoneId, string>> = Object.fromEntries(
  SHOT_ZONE_DEFINITIONS.map((zone) => [zone.id, zone.rule]),
) as Readonly<Record<ShotZoneId, string>>;

/** The SVG path for a zone's fills, in court coordinates with y still pointing up. */
export function zonePath(zone: ShotZone): string {
  return zone.outline
    .map((ring) => `M ${ring.map(([x, y]) => `${round(x)} ${round(-y)}`).join(' L ')} Z`)
    .join(' ');
}

/* ── Colour ────────────────────────────────────────────────────
 * How a zone's rate becomes a fill is part of the picture, not of either
 * renderer: the site and the Activity draw the same board, so they have to
 * colour it from the same ramp, and a tuned stop has to reach both.
 */

/**
 * Hot-zone fills, cold to hot: red for worse than the league, green for better.
 *
 * Red-to-green is the shot-chart convention and is what this chart uses. These
 * particular stops are chosen rather than inherited, because the usual picks
 * collapse under the most common colour deficiency: a red-to-green ramp drawn
 * from the obvious hues measures 6.6 end-to-end in CAM02-UCS under deuteranopia,
 * below the ~10 where two colours stop being reliably distinguishable, so "hot
 * here" and "cold here" render as the same olive. This set measures 24.4 — the
 * best of the red-green candidates tested — by separating the ends in lightness
 * as well as hue, which is what survives the deficiency.
 */
export const EFFICIENCY_STOPS = ['#A01C33', '#D08C92', '#F5F2EC', '#9BCF94', '#4CAF50'] as const;

/** Percentage points either side of the league average that span the ramp. */
export const EFFICIENCY_SPREAD = 10;

/** The ramp at `t`, clamped: 0 is the cold end, 1 the hot end. */
export function rampColor(t: number): string {
  const clamped = Math.min(1, Math.max(0, t));
  const span = (EFFICIENCY_STOPS.length - 1) * clamped;
  const low = Math.min(EFFICIENCY_STOPS.length - 2, Math.floor(span));
  const mix = span - low;
  const parse = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const [a, b] = [parse(EFFICIENCY_STOPS[low]!), parse(EFFICIENCY_STOPS[low + 1]!)];
  const channel = (i: number) => Math.round(a[i]! + (b[i]! - a[i]!) * mix);
  return `rgb(${channel(0)} ${channel(1)} ${channel(2)})`;
}

/**
 * The fill for one zone: its rate against the league's from the same spot, over
 * the same season and season type.
 *
 * Null when there is nothing to compare — the player has not shot from the zone,
 * or the league has no attempts there — which a renderer draws as no data rather
 * than as a mid-ramp colour. The ramp's neutral midpoint is a real value (exactly
 * league average), and conflating the two would read an empty zone as an average
 * one.
 */
export function efficiencyFill(
  fgPct: number | null,
  leagueFgPct: number | null | undefined,
): string | null {
  if (fgPct === null || leagueFgPct == null) return null;
  return rampColor(0.5 + (fgPct - leagueFgPct) / (2 * EFFICIENCY_SPREAD));
}

/** The court's painted markings, as SVG paths in court coordinates. */
export const COURT_MARKINGS: readonly string[] = [
  // Baseline, sidelines and half court.
  `M ${-COURT.halfWidth} ${round(COURT.rimToBaseline)} L ${COURT.halfWidth} ${round(
    COURT.rimToBaseline,
  )}`,
  `M ${-COURT.halfWidth} ${-round(COURT.rimToBaseline)} L ${-COURT.halfWidth} ${-round(
    COURT.halfCourtY,
  )}`,
  `M ${COURT.halfWidth} ${-round(COURT.rimToBaseline)} L ${COURT.halfWidth} ${-round(
    COURT.halfCourtY,
  )}`,
  `M ${-COURT.halfWidth} ${-round(COURT.halfCourtY)} L ${COURT.halfWidth} ${-round(
    COURT.halfCourtY,
  )}`,
  // The lane.
  `M ${-COURT.paintHalfWidth} ${round(COURT.rimToBaseline)} L ${COURT.paintHalfWidth} ${round(
    COURT.rimToBaseline,
  )} L ${COURT.paintHalfWidth} ${round(-COURT.freeThrowLineY)} L ${-COURT.paintHalfWidth} ${round(
    -COURT.freeThrowLineY,
  )} Z`,
  // The free-throw circle, both halves.
  `M -60 ${round(-COURT.freeThrowLineY)} A 60 60 0 0 0 60 ${round(
    -COURT.freeThrowLineY,
  )} A 60 60 0 0 0 -60 ${round(-COURT.freeThrowLineY)}`,
  // The restricted arc.
  `M ${-COURT.restrictedRadius} 0 A ${COURT.restrictedRadius} ${COURT.restrictedRadius} 0 0 1 ${
    COURT.restrictedRadius
  } 0`,
  // The three-point line: corner, arc, corner.
  `M ${-COURT.cornerThreeX} ${round(COURT.rimToBaseline)} L ${-COURT.cornerThreeX} ${round(
    -CORNER_JOIN_Y,
  )} A ${COURT.threeRadius} ${COURT.threeRadius} 0 0 1 ${COURT.cornerThreeX} ${round(
    -CORNER_JOIN_Y,
  )} L ${COURT.cornerThreeX} ${round(COURT.rimToBaseline)}`,
  // Backboard and rim.
  `M -30 ${round(COURT.rimToBaseline - 40)} L 30 ${round(COURT.rimToBaseline - 40)}`,
  `M -7.5 0 A 7.5 7.5 0 0 0 7.5 0 A 7.5 7.5 0 0 0 -7.5 0`,
];
