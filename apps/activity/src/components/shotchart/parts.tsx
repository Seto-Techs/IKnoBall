import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Lock, Search, X } from 'lucide-react';
import { SHOT_ZONE_DEFINITIONS, type ShotZoneGroup } from '@iknoball/shot-zones';
import { Avatar, Panel } from '../kit';
import { headshotUrl } from '../../lib/lebronnect';
import { useResource } from '../../lib/api';
import {
  searchShotChartPlayers,
  type ChartPlayer,
  type RevealRung,
  type ShotChartAnswer,
  type ShotChartBoard,
  type ShotChartPuzzle,
  type ShotChartReveal,
} from '../../lib/shotchart';

/**
 * Shot Chart's furniture, ported from the site so the activity and the web
 * board are the same game seen twice: the same five rungs, the same shot diet,
 * the same answer card. Only the scale is smaller — a Discord window is about
 * 390px tall in landscape, so every metric here is tuned down a step while the
 * type stays readable.
 */

/**
 * The rungs, in the order they appear.
 *
 * The shooting line leads and is free: it is on the chart already, so it is not
 * a locked slot. The five paid rungs follow, with team last as the confirmation
 * that turns a shortlist into a name.
 */
const FREE_RUNG: { kind: RevealRung; label: string } = {
  kind: 'shooting',
  label: 'FG% · 3P%',
};

const LADDER: { kind: RevealRung; label: string }[] = [
  { kind: 'position', label: 'Position' },
  { kind: 'ppg', label: 'Points' },
  { kind: 'rpg', label: 'Rebounds' },
  { kind: 'apg', label: 'Assists' },
  { kind: 'team', label: 'Team' },
];

/** The three bands a shot diet is read in. */
const DIET_GROUPS: { id: ShotZoneGroup; label: string }[] = [
  { id: 'paint', label: 'Paint' },
  { id: 'midRange', label: 'Mid-range' },
  { id: 'three', label: 'Three' },
];

/* ── Guess box ───────────────────────────────────────────────── */

/**
 * The player search, wired to the game's own endpoint.
 *
 * Two characters is the floor because one letter matches the whole league, and
 * the list is capped server-side. A name already guessed is filtered out before
 * it is shown, so the ladder cannot be walked twice on one guess.
 */
export function PlayerSearch({
  exclude,
  onPick,
  pending,
}: {
  exclude: string[];
  /** Spends one guess. Resolves to a rejection message, or null when accepted. */
  onPick: (player: ChartPlayer) => Promise<string | null>;
  pending: boolean;
}) {
  const [query, setQuery] = useState('');
  // 180ms is long enough that a typed name is one request instead of five, and
  // short enough that the list feels like it is keeping up.
  const [needle, setNeedle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const [listOpen, setListOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => setNeedle(query), 180);
    return () => clearTimeout(timer);
  }, [query]);

  const matches = useResource(() => searchShotChartPlayers(needle), needle);
  const suggestions = useMemo(
    () => (matches.data ?? []).filter((player) => !exclude.includes(player.id)),
    [matches.data, exclude],
  );
  const open = listOpen && needle.trim().length >= 2;

  async function choose(player: ChartPlayer) {
    if (pending) return;
    const reason = await onPick(player);
    if (reason) {
      setError(reason);
      setListOpen(false);
      return;
    }
    setError(null);
    setQuery('');
    setNeedle('');
    setActive(0);
    setListOpen(false);
    inputRef.current?.focus();
  }

  return (
    <div className="min-w-[11rem] flex-1">
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400"
          aria-hidden
        />
        <input
          ref={inputRef}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            setError(null);
            setListOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive((index) => Math.min(index + 1, suggestions.length - 1));
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive((index) => Math.max(index - 1, 0));
            }
            if (event.key === 'Enter' && suggestions[active]) {
              event.preventDefault();
              void choose(suggestions[active]);
            }
            if (event.key === 'Escape') {
              setQuery('');
              setListOpen(false);
            }
          }}
          role="combobox"
          aria-expanded={open && suggestions.length > 0}
          aria-controls="shotchart-suggestions"
          aria-autocomplete="list"
          aria-label="Search for the player whose shot chart this is"
          placeholder="Search players…"
          className={`h-10 w-full rounded-lg border bg-white pl-9 pr-3 text-[14px] text-brand-ink placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-brand-navy/30 ${
            error ? 'border-brand-red' : 'border-stone-300 focus:border-brand-navy'
          }`}
        />

        {open && suggestions.length > 0 && (
          <ul
            id="shotchart-suggestions"
            role="listbox"
            className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-brand-line bg-white shadow-lg"
          >
            {suggestions.map((player, index) => (
              <li key={player.id} role="option" aria-selected={index === active}>
                <button
                  type="button"
                  onMouseEnter={() => setActive(index)}
                  onClick={() => void choose(player)}
                  className={`flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors ${
                    index === active ? 'bg-brand-cream' : 'bg-white'
                  }`}
                >
                  <Avatar
                    name={player.name}
                    image={headshotUrl(player.externalId, '260x190')}
                    size={28}
                    className="ring-1 ring-stone-300"
                  />
                  <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-brand-ink">
                    {player.name}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-stone-300" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p
        className={`mt-1.5 text-[11.5px] leading-snug ${error ? 'text-brand-red' : 'text-stone-500'}`}
        role={error ? 'alert' : undefined}
      >
        {error ??
          (pending
            ? 'Checking…'
            : open && matches.loading
              ? 'Searching…'
              : 'A wrong guess unlocks the next clue.')}
      </p>
    </div>
  );
}

/* ── The ladder ──────────────────────────────────────────────── */

/**
 * The shooting line and the five rungs, always all six.
 *
 * An unearned rung is a locked slot rather than an absent row, so the count is
 * visible and the ladder does not grow under the reader as they miss. The badge
 * is always the rung's number — never a tick, because a clue is what a miss buys
 * and a check mark would read as a success when it means the opposite.
 */
export function Ladder({ earned }: { earned: Map<RevealRung, ShotChartReveal> }) {
  const shooting = earned.get(FREE_RUNG.kind);

  return (
    <div className="flex flex-col gap-1.5">
      {/* The shooting line, which costs no guess: the chart's twelve tallies
          already sum to it, so it is served with the board rather than earned.
          Drawn outside the numbered list so it does not read as rung one. */}
      <div className="flex items-center gap-2.5 rounded-lg border border-brand-line bg-white px-3 py-2">
        <span
          className="text-[9px] font-bold uppercase tracking-[0.14em] text-stone-400"
          aria-hidden
        >
          On the chart
        </span>
        <span className="min-w-0 flex-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-stone-500">
          {FREE_RUNG.label}
        </span>
        <span className="shrink-0 font-heading text-[15px] font-semibold tabular-nums text-brand-ink">
          {shooting?.value ?? '—'}
        </span>
      </div>

      <ol className="rounded-lg border border-brand-line bg-stone-50">
        {LADDER.map((rung, index) => {
          const reveal = earned.get(rung.kind);
          return (
            <li
              key={rung.kind}
              className={`flex items-center gap-2.5 border-t border-brand-line px-3 py-2 first:border-t-0 ${
                reveal ? '' : 'opacity-60'
              }`}
            >
              <span
                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold tabular-nums ${
                  reveal ? 'bg-brand-navy text-white' : 'bg-stone-200 text-stone-500'
                }`}
                aria-hidden
              >
                {index + 1}
              </span>
              <span className="min-w-0 flex-1 text-[10.5px] font-bold uppercase tracking-[0.12em] text-stone-500">
                {rung.label}
              </span>
              {reveal ? (
                <span className="shrink-0 font-heading text-[15px] font-semibold tabular-nums text-brand-ink">
                  {reveal.value}
                </span>
              ) : (
                <Lock className="h-3.5 w-3.5 shrink-0 text-stone-300" aria-label="Locked" />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ── Shot diet ───────────────────────────────────────────────── */

type DietRow = {
  id: ShotZoneGroup;
  label: string;
  fga: number;
  fgm: number;
  fgPct: number | null;
  share: number;
};

function dietOf(board: ShotChartBoard): DietRow[] {
  const total = board.zones.reduce((sum, zone) => sum + zone.fga, 0);
  return DIET_GROUPS.map((group) => {
    const zones = board.zones.filter((zone) => {
      const definition = SHOT_ZONE_DEFINITIONS.find((entry) => entry.id === zone.id);
      return definition?.group === group.id;
    });
    const fga = zones.reduce((sum, zone) => sum + zone.fga, 0);
    const fgm = zones.reduce((sum, zone) => sum + zone.fgm, 0);
    return {
      ...group,
      fga,
      fgm,
      fgPct: fga > 0 ? (fgm / fga) * 100 : null,
      share: total > 0 ? (fga / total) * 100 : 0,
    };
  }).sort((a, b) => b.share - a.share);
}

/**
 * Where the shots come from: three bars, largest first.
 *
 * The strongest single read on the chart — a centre with 70% of his attempts in
 * the paint and a guard with 45% from three are different sports — and it is
 * twelve numbers the reader would otherwise have to total themselves. Pure
 * arithmetic on the printed tallies, so it reveals nothing the chart does not.
 *
 * The launch card shows the same three bars with only their share, which is the
 * hook rather than the read.
 */
export function ShotDiet({ board, compact = false }: { board: ShotChartBoard; compact?: boolean }) {
  const diet = useMemo(() => dietOf(board), [board]);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {!compact && (
        <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
          Shot diet
        </span>
      )}
      <ul className="flex flex-col gap-2">
        {diet.map((row) => (
          <li key={row.id}>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[10.5px] font-bold uppercase tracking-[0.1em] text-stone-600">
                {row.label}
              </span>
              <span className="font-heading text-[13px] font-semibold tabular-nums text-brand-ink">
                {row.share.toFixed(0)}%
                {!compact && (
                  <span className="ml-1.5 text-[10px] font-normal text-stone-400">
                    {row.fgm}/{row.fga}
                    {row.fgPct === null ? '' : ` · ${row.fgPct.toFixed(0)}%`}
                  </span>
                )}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-stone-200">
              <div
                className="h-full rounded-full bg-brand-navy/70"
                style={{ width: `${Math.max(row.share, 1)}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── Wrong guesses ───────────────────────────────────────────── */

/**
 * The misses, as a trail.
 *
 * A correct guess is left out on purpose: it is the answer, and the answer has
 * the search bar's slot. What is left is capped at `maxGuesses - 1`, because the
 * last guess reveals the answer instead of earning a clue.
 */
export function WrongGuesses({ history }: { history: ShotChartPuzzle['history'] }) {
  const misses = history.filter((row) => !row.correct).slice(0, 5);
  if (misses.length === 0) return null;

  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
        Wrong guesses
      </span>
      <ul className="flex flex-col gap-1">
        {misses.map((row, index) => (
          <li
            key={`${row.playerId}-${index}`}
            className="flex items-center gap-2 rounded-md border border-brand-line bg-white px-2 py-1.5 text-[11px] text-stone-500"
          >
            <span className="font-heading text-[10px] font-bold tabular-nums text-stone-400">
              {index + 1}
            </span>
            <span className="min-w-0 flex-1 truncate font-semibold">{row.name}</span>
            <X className="h-3.5 w-3.5 shrink-0 text-stone-300" aria-label="Wrong" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ── The answer ──────────────────────────────────────────────── */

/**
 * Relative luminance, so a bright club colour can flip the card's text to ink.
 * Gold and silver are unreadable under white.
 */
function hexLuminance(hex: string): number {
  const r = parseInt(hex.slice(1, 3), 16) / 255;
  const g = parseInt(hex.slice(3, 5), 16) / 255;
  const b = parseInt(hex.slice(5, 7), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

/**
 * The reveal, in the search bar's slot.
 *
 * Laid out like the player detail hero: the club's colour fills the card, the
 * identity sits left, and the season's averages run as big tabular numbers on
 * the right. A win and a loss stay distinguishable by the mark and the sub-line,
 * while the club colour — the team's identity, not the result — fills both.
 */
export function AnswerCard({
  answer,
  solved,
  misses,
}: {
  answer: ShotChartAnswer;
  solved: boolean;
  misses: number;
}) {
  const color = answer.team?.color ?? '#1C4188';
  const bright = hexLuminance(color) > 0.45;
  const tone = bright ? 'text-brand-ink' : 'text-white';
  const muted = bright ? 'text-brand-ink/70' : 'text-white/75';

  return (
    <div
      className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-3 py-2.5"
      style={{ backgroundColor: color }}
    >
      <span
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${
          solved ? 'bg-white text-[#2E7D32]' : 'bg-white/90 text-[#A01C33]'
        }`}
        aria-hidden
      >
        {solved ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}
      </span>

      <Avatar
        name={answer.name}
        image={headshotUrl(answer.externalId, '260x190')}
        size={36}
        className="ring-2 ring-white/80"
      />

      <div className="min-w-0">
        <p className={`text-[9.5px] font-bold uppercase tracking-[0.14em] ${muted}`}>
          {solved ? 'Solved' : 'Missed'}
          {answer.team ? ` · ${answer.team.abbr}` : ''}
        </p>
        <p
          className={`font-heading text-[17px] font-bold uppercase leading-tight tracking-wide ${tone}`}
        >
          {answer.name}
        </p>
        <p className={`text-[10.5px] ${muted}`}>
          {solved
            ? `Found in ${misses + 1} ${misses + 1 === 1 ? 'guess' : 'guesses'}`
            : 'Out of guesses'}
        </p>
      </div>

      <div className="ml-auto flex shrink-0 items-baseline gap-3 sm:gap-4">
        {[
          { label: 'PPG', value: answer.ppg.toFixed(1) },
          { label: 'RPG', value: answer.rpg.toFixed(1) },
          { label: 'APG', value: answer.apg.toFixed(1) },
          { label: 'Height', value: answer.height || '—' },
        ].map((stat) => (
          <div key={stat.label} className="text-right">
            <p className={`font-heading text-xl font-black leading-none tabular-nums ${tone}`}>
              {stat.value}
            </p>
            <p className={`mt-0.5 text-[9px] font-bold uppercase tracking-[0.14em] ${muted}`}>
              {stat.label}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ── Reference ───────────────────────────────────────────────── */

export function HowTo() {
  return (
    <Panel title="How to play">
      <ol className="space-y-2 px-4 py-3 text-[13.5px] leading-relaxed text-stone-600">
        <li className="flex gap-2">
          <span className="font-heading font-bold text-brand-orange">1</span>
          The court is one player’s season: twelve zones, made and attempted, coloured against the
          league’s average from that spot.
        </li>
        <li className="flex gap-2">
          <span className="font-heading font-bold text-brand-orange">2</span>
          Name the shooter. You get six guesses, and the season is already printed.
        </li>
        <li className="flex gap-2">
          <span className="font-heading font-bold text-brand-orange">3</span>
          Every miss unlocks the next clue — position, points, rebounds, assists, then the team.
        </li>
      </ol>
    </Panel>
  );
}

export function HouseRules() {
  return (
    <Panel title="House rules">
      <ul className="space-y-2 px-4 py-3 text-[13.5px] leading-relaxed text-stone-600">
        <li className="border-l-2 border-basketball-400 pl-2.5">
          <span className="font-semibold text-brand-ink">The season is the board.</span> One
          player-season per chart, so the answer is always a name and never a year.
        </li>
        <li className="border-l-2 border-brand-line pl-2.5">
          <span className="font-semibold text-brand-ink">The shooting line is free.</span> It is
          already on the chart, so it is never a guess spent.
        </li>
        <li className="border-l-2 border-brand-line pl-2.5">
          <span className="font-semibold text-brand-ink">No clues after the sixth.</span> The last
          guess reveals the answer either way.
        </li>
      </ul>
    </Panel>
  );
}
