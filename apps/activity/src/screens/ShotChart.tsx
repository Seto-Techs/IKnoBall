import { useEffect, useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import { Court, CourtSkeleton } from '../components/shotchart/Court';
import {
  AnswerCard,
  HouseRules,
  HowTo,
  Ladder,
  PlayerSearch,
  ShotDiet,
  WrongGuesses,
} from '../components/shotchart/parts';
import { Skeleton } from '../components/kit';
import { messageOf, useResource } from '../lib/api';
import {
  fetchShotChartMe,
  solvedIn,
  submitChartGuess,
  type ChartPlayer,
  type ShotChartPuzzle,
  type ShotChartStats,
} from '../lib/shotchart';

/**
 * Shot Chart: name the player from one season of his shot chart.
 *
 * The board, the ladder and the answer all come from `/minigames/shot-chart`,
 * so the client never decides whether a guess was right, how far the ladder has
 * advanced or how many guesses are left. One request carries today's board with
 * this viewer's progress — inside Discord there is always a session — and a
 * guess returns the board as it now stands, which replaces what is on screen.
 *
 * The court is the whole clue and it is complete from the first frame. Nothing
 * in the payload names the shooter until the board is over.
 */
export function ShotChart() {
  const me = useResource(fetchShotChartMe);
  const [puzzle, setPuzzle] = useState<ShotChartPuzzle | null>(null);
  const [pending, setPending] = useState(false);

  // The server is the source of truth for a board in progress: a reopened
  // activity resumes at the rung the viewer actually earned, not at the top.
  useEffect(() => {
    if (me.data) setPuzzle(me.data.puzzle);
  }, [me.data]);

  /** One guess. The server decides whether it was right and what it unlocks. */
  async function guess(player: ChartPlayer): Promise<string | null> {
    if (pending) return null;
    setPending(true);
    try {
      const outcome = await submitChartGuess(player.id);
      setPuzzle(outcome.puzzle);
      // A finished board moves the streak, which lives on the record beside the
      // board — so it is asked for again rather than left a day behind.
      if (outcome.puzzle.finished) me.reload();
      return null;
    } catch (error) {
      return messageOf(error);
    } finally {
      setPending(false);
    }
  }

  const failure = !puzzle && !me.loading ? me.error : null;

  return (
    <div className="h-full overflow-y-auto overscroll-contain">
      <div className="flex min-h-full flex-col gap-3 p-3 sm:p-4">
        <section className="flex flex-col overflow-hidden rounded-xl border border-brand-line bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-brand-line bg-stone-50 px-3 py-2 sm:px-4">
            <span className="whitespace-nowrap font-heading text-[12px] font-bold uppercase tracking-[0.22em] text-brand-navyDark">
              Shot Chart{puzzle ? ` · #${puzzle.number}` : ''}
            </span>
            <span className="whitespace-nowrap text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
              Whose season is this?
            </span>
          </div>

          {puzzle ? (
            <Board puzzle={puzzle} onGuess={guess} pending={pending} />
          ) : failure ? (
            /* A failed board is a dead end otherwise: nothing on this screen
               refetches, so the only way back would be closing the activity. */
            <div className="flex min-h-[17rem] flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
              <p className="text-sm font-medium leading-snug text-brand-red">{failure}</p>
              <button
                type="button"
                onClick={me.reload}
                className="rounded-md bg-brand-navy px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-white transition-colors hover:bg-brand-navyDark"
              >
                Try again
              </button>
            </div>
          ) : (
            <BoardSkeleton />
          )}
        </section>

        {/* The record is about the season, not about today, so it only appears
            once there is one to report. */}
        {me.data && me.data.stats.played > 0 && <StatsRow stats={me.data.stats} />}

        {/* The card fills the window, so the reference panels sit under it — the
            place the site puts them, and the place a player looks once the chart
            has them stuck. */}
        <div className="grid shrink-0 gap-3 md:grid-cols-2">
          <HowTo />
          <HouseRules />
        </div>
      </div>
    </div>
  );
}

/**
 * The day's board: the search (or the answer), the season and the guess count,
 * then the court and its rail.
 */
function Board({
  puzzle,
  onGuess,
  pending,
}: {
  puzzle: ShotChartPuzzle;
  onGuess: (player: ChartPlayer) => Promise<string | null>;
  pending: boolean;
}) {
  const earned = useMemo(
    () => new Map(puzzle.reveals.map((reveal) => [reveal.kind, reveal])),
    [puzzle.reveals],
  );
  const solved = solvedIn(puzzle);
  const misses = puzzle.history.filter((row) => !row.correct).length;

  return (
    <>
      {/* One header row: the search (or the answer), then the season, the
          verdict and the guess count. The site runs the same row; it is kept to
          one line here because a mobile-landscape window is only about 390px
          tall and every row above the court is a row of the clue not seen. */}
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-brand-line bg-stone-50 px-3 py-2.5 sm:px-4">
        {puzzle.finished && puzzle.answer ? (
          <AnswerCard answer={puzzle.answer} solved={solved !== null} misses={misses} />
        ) : (
          <PlayerSearch
            exclude={puzzle.history.map((row) => row.playerId)}
            onPick={onGuess}
            pending={pending}
          />
        )}

        <span className="shrink-0 rounded-md border border-brand-line bg-white px-2.5 py-1 font-heading text-[12px] font-bold uppercase tracking-widest text-brand-navyDark">
          {puzzle.board.season}
        </span>
        {solved !== null ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#2E7D32]/30 bg-[#2E7D32]/10 px-2.5 py-1 font-heading text-[12px] font-bold uppercase tracking-widest text-[#2E7D32]">
            <Check className="h-3 w-3" aria-hidden /> Solved
          </span>
        ) : puzzle.finished ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#A01C33]/30 bg-[#A01C33]/10 px-2.5 py-1 font-heading text-[12px] font-bold uppercase tracking-widest text-[#A01C33]">
            <X className="h-3 w-3" aria-hidden /> Missed
          </span>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-500">
            {solved !== null
              ? `Solved in ${solved}`
              : puzzle.finished
                ? `${puzzle.maxGuesses} of ${puzzle.maxGuesses}`
                : `Guess ${misses + 1} of ${puzzle.maxGuesses}`}
          </span>
          <div className="flex gap-1" aria-hidden>
            {Array.from({ length: puzzle.maxGuesses }, (_, index) => (
              <span
                key={index}
                className={`h-1.5 w-4 rounded-full ${
                  index < misses
                    ? 'bg-basketball-500'
                    : solved !== null && index === misses
                      ? 'bg-[#2E7D32]'
                      : 'bg-stone-200'
                }`}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="grid gap-4 p-3 sm:p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]">
        <div className="min-w-0">
          <Court board={puzzle.board} className="mx-auto max-w-[560px]" />
        </div>

        <aside className="flex min-w-0 flex-col gap-3">
          <Ladder earned={earned} />
          <ShotDiet board={puzzle.board} />
          <WrongGuesses history={puzzle.history} />
        </aside>
      </div>
    </>
  );
}

/** The season's record: three numbers, from the same read as the board. */
function StatsRow({ stats }: { stats: ShotChartStats }) {
  const tiles = [
    { label: 'Streak', value: String(stats.streak), caption: 'days running' },
    { label: 'Solved', value: String(stats.solved), caption: 'boards all time' },
    {
      label: 'Average',
      value: stats.average === 0 ? '—' : stats.average.toFixed(1),
      caption: 'guesses per solve',
    },
  ];

  return (
    <div className="grid grid-cols-3 gap-2">
      {tiles.map((tile) => (
        <div key={tile.label} className="rounded-lg border border-brand-line bg-white px-3 py-2">
          <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-stone-400">
            {tile.label}
          </p>
          <p className="font-heading text-xl font-bold leading-tight text-brand-ink">
            {tile.value}
          </p>
          <p className="text-[10px] leading-tight text-stone-500">{tile.caption}</p>
        </div>
      ))}
    </div>
  );
}

/**
 * The board before it lands.
 *
 * A skeleton in the board's own shape rather than a spinner: the court is the
 * biggest thing on the screen, so holding its space is what stops the card
 * jumping when the league's numbers arrive.
 */
function BoardSkeleton() {
  return (
    <div aria-busy className="flex min-h-[17rem] flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-brand-line bg-stone-50 px-3 py-2.5 sm:px-4">
        <Skeleton className="h-10 flex-1 rounded-lg bg-stone-200" />
      </div>
      <div className="flex items-center gap-2 border-b border-brand-line bg-stone-50 px-3 pb-2.5 sm:px-4">
        <Skeleton className="h-6 w-16 rounded bg-stone-200" />
        <Skeleton className="ml-auto h-3 w-20 rounded bg-stone-200" />
      </div>

      <div className="grid gap-4 p-3 sm:p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,19rem)]">
        <div className="min-w-0">
          <CourtSkeleton />
        </div>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-9 rounded-lg bg-stone-200" />
            {[0, 1, 2, 3, 4].map((row) => (
              <Skeleton key={row} className="h-8 rounded bg-stone-100" />
            ))}
          </div>
          <div className="flex flex-col gap-2 pt-1">
            {[0, 1, 2].map((row) => (
              <Skeleton key={row} className="h-5 rounded bg-stone-100" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
