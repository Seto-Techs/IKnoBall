import { useId, useMemo } from 'react';
import {
  COURT,
  COURT_MARKINGS,
  EFFICIENCY_STOPS,
  ZONES,
  efficiencyFill,
  zonePath,
} from '@iknoball/shot-zones/chart';
import type { ShotZoneId } from '@iknoball/shot-zones';
import type { ShotChartBoard } from '../../lib/shotchart';

/**
 * The half court, at Discord's scale.
 *
 * Same geometry, same ramp, same two numbers per zone as the site's chart — it
 * is the same picture, drawn for a window that is often only about 390px tall.
 * What it drops is the hover readout: an Activity is played on a phone in
 * landscape as often as on a desktop, and the zone's numbers are already printed
 * on the zone, so a tooltip nobody can reach would only be dead code.
 *
 * Every zone is coloured against the league average from that spot, which is
 * what a hot-zone chart means: 40% from the restricted area is dreadful and 40%
 * from the top of the key is excellent, so a raw percentage is not comparable
 * across zones.
 */

/** The half court, with a margin so the baseline and half court are not flush. */
const VIEW = { x: -262, y: -420, width: 524, height: 480 };

/**
 * The type size for every zone's numbers, in court units.
 *
 * One size across the whole chart, because a reader compares the numbers from
 * zone to zone and a size that drifts makes the comparison harder for no
 * reason. The tight zones — the restricted area and the wings — are placed so
 * the full-size block clears their outlines.
 */
const LABEL_SIZE = 11;

/**
 * The rule drawn along each zone boundary, over a white halo.
 *
 * No single grey clears both ends of the ramp — the fills run from cream to dark
 * red — so the boundary is a dark rule with a white halo under it. The pair
 * clears at least 3.4:1 against every stop, which is why there are two strokes
 * per zone rather than one.
 */
const ZONE_BORDER = '#4A443E';
const ZONE_BORDER_HALO = '#FFFFFF';
const ZONE_BORDER_HALO_WIDTH = 3;

export function Court({ board, className }: { board: ShotChartBoard; className?: string }) {
  const hatchId = useId();

  const statById = useMemo(
    () => new Map(board.zones.map((zone) => [zone.id, zone])),
    [board.zones],
  );

  const fillFor = (id: ShotZoneId): string => {
    const stat = statById.get(id);
    // No attempts is drawn as hatching, not as a mid-ramp colour: the ramp's
    // neutral midpoint is a real value (exactly league average), and conflating
    // the two would read an empty zone as an average one.
    return efficiencyFill(stat?.fgPct ?? null, board.leagueFgPct[id]) ?? `url(#${hatchId})`;
  };

  return (
    // The chart fills its container instead of sizing to its own content, so it
    // stays square to the column it is given.
    <div className={`w-full ${className ?? ''}`}>
      <svg
        viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.width} ${VIEW.height}`}
        className="w-full touch-none select-none"
        role="img"
        aria-label={`Shot zone chart: ${board.totalFga} attempts, ${board.totalFgm} made, ${board.season} season`}
      >
        <defs>
          {/* "No attempts" is hatched so it cannot be read as a value. */}
          <pattern
            id={hatchId}
            width={10}
            height={10}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width={10} height={10} fill="#F7F5F2" />
            <line x1={0} y1={0} x2={0} y2={10} stroke="#E0DAD2" strokeWidth={4} />
          </pattern>
        </defs>

        {/* The zone partition: a halo under a rule, because a single stroke
            cannot clear both ends of the ramp. */}
        <g>
          {ZONES.map((zone) => (
            <path
              key={zone.id}
              d={zonePath(zone)}
              fill={fillFor(zone.id)}
              fillRule="evenodd"
              stroke={ZONE_BORDER_HALO}
              strokeWidth={ZONE_BORDER_HALO_WIDTH}
            />
          ))}
          {ZONES.map((zone) => (
            <path
              key={`${zone.id}-border`}
              d={zonePath(zone)}
              fill="none"
              fillRule="evenodd"
              stroke={ZONE_BORDER}
              strokeWidth={1}
            />
          ))}
        </g>

        {/* The painted court. */}
        <g fill="none" stroke="#B9B2A9" strokeWidth={2} strokeLinejoin="round">
          {COURT_MARKINGS.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>

        {/* Each zone's made/attempted and percentage. The white outline keeps
            the numbers legible on any fill. */}
        {ZONES.flatMap((zone) =>
          zone.labelAt.map((point, index) => {
            const stat = statById.get(zone.id);
            const fga = stat?.fga ?? 0;
            const fgm = stat?.fgm ?? 0;
            const pct = stat?.fgPct ?? null;
            const attemptsLabel = `${fgm}/${fga}`;
            const percentage = pct === null ? '—' : `${pct.toFixed(0)}%`;
            const inline = zone.labelLayout === 'inline';
            return (
              <g
                key={`${zone.id}-${index}`}
                transform={`translate(${point[0]} ${-point[1]}) rotate(${zone.labelRotation ?? 0})`}
                textAnchor="middle"
                dominantBaseline="middle"
                className="pointer-events-none"
                stroke="#FFFFFF"
                paintOrder="stroke"
                strokeLinejoin="round"
              >
                {inline ? (
                  <text fontSize={LABEL_SIZE} fontWeight={700} fill="#2A2622" strokeWidth={3.2}>
                    {attemptsLabel}
                    <tspan dx={5} fill="#4A443E">
                      {percentage}
                    </tspan>
                  </text>
                ) : (
                  <>
                    <text
                      y={-6}
                      fontSize={LABEL_SIZE}
                      fontWeight={700}
                      fill="#2A2622"
                      strokeWidth={3.5}
                    >
                      {attemptsLabel}
                    </text>
                    <text
                      y={9}
                      fontSize={LABEL_SIZE}
                      fontWeight={700}
                      fill="#4A443E"
                      strokeWidth={3}
                    >
                      {percentage}
                    </text>
                  </>
                )}
              </g>
            );
          }),
        )}
      </svg>

      {/* The scale, so the colours mean something without a hover. */}
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-[11px] text-stone-600">
        <span className="flex items-center gap-2">
          <span className="font-bold uppercase tracking-widest text-stone-500">Worse</span>
          <span
            className="h-2.5 w-24 rounded-full"
            style={{ background: `linear-gradient(to right, ${EFFICIENCY_STOPS.join(', ')})` }}
            aria-hidden
          />
          <span className="font-bold uppercase tracking-widest text-stone-500">Better</span>
        </span>
        <span className="flex items-center gap-1.5">
          <svg width="14" height="14" aria-hidden>
            <rect width="14" height="14" rx="2" fill="#F7F5F2" stroke="#E0DAD2" />
            <line x1="3" y1="11" x2="11" y2="3" stroke="#E0DAD2" strokeWidth="4" />
          </svg>
          <span className="font-bold uppercase tracking-widest text-stone-500">No attempts</span>
        </span>
        {/* Each zone carries two numbers, in this order. Named rather than left
            to be inferred, because a bare percentage beside a count could read
            either way round. */}
        <span className="font-bold uppercase tracking-widest text-stone-500">Made/att · FG%</span>
      </div>
    </div>
  );
}

/**
 * The half court, before the board lands.
 *
 * A skeleton in the chart's own shape rather than a spinner: the court is the
 * biggest thing on the screen, and holding its space is what stops the card
 * jumping when the league's numbers arrive.
 */
export function CourtSkeleton() {
  return (
    <div aria-busy className="w-full">
      <div className="mx-auto aspect-[524/480] w-full max-w-[560px] rounded-lg bg-stone-100">
        <svg
          viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.width} ${VIEW.height}`}
          className="h-full w-full"
          aria-hidden
        >
          <rect
            x={-COURT.halfWidth}
            y={-COURT.halfCourtY}
            width={COURT.halfWidth * 2}
            height={COURT.halfCourtY + COURT.rimToBaseline}
            fill="#F7F5F2"
          />
          <g fill="none" stroke="#E0DAD2" strokeWidth={2} strokeLinejoin="round">
            {COURT_MARKINGS.map((d) => (
              <path key={d} d={d} />
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
}
