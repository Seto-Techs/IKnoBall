import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { ArrowLeft } from 'lucide-react';
import { DashboardHeader } from '../components/dashboard/Header';
import { ShotChartBoard } from '../components/shotchart/Board';
import { useTeams } from '../lib/api';
import { useSession, useSignOut } from '../lib/use-auth';
import {
  useShotChartGuess,
  useShotChartMe,
  useShotChartPuzzle,
  type ChartPlayer,
} from '../lib/use-shotchart';

export const Route = createFileRoute('/games_/shotchart')({
  component: ShotChartPage,
});

/**
 * Shot Chart: name the player from one season of his shot chart.
 *
 * The board is public, so the chart is readable before there is a session — it
 * names nobody, and a blurred court is a worse front door than the puzzle. The
 * guess is not: six guesses only mean something if the count lives on the
 * server, so a signed-out reader is sent to sign in the moment they try to play.
 */
function ShotChartPage() {
  const navigate = useNavigate();
  const { data: session, isPending: sessionLoading, isFetching: sessionFetching } = useSession();
  const signOut = useSignOut();
  const user = session?.user;

  const { data: teams } = useTeams({ enabled: !!user });
  const { data: puzzle, isLoading: puzzleLoading } = useShotChartPuzzle();
  const me = useShotChartMe(!!user);
  const guess = useShotChartGuess();

  useEffect(() => {
    if (sessionLoading || sessionFetching) return;
    if (user && !user.favoriteTeam) navigate({ to: '/onboarding' });
  }, [sessionLoading, sessionFetching, user, navigate]);

  if (sessionLoading || sessionFetching) return null;
  if (user && !user.favoriteTeam) return null;

  const team = teams?.find((entry) => entry.abbreviation === user?.favoriteTeam) ?? null;
  const accentColor = team?.primaryColor ?? '#1C4188';

  // The signed-in view is the one with progress folded in; the public puzzle is
  // the fallback, and it is the same board minus the history.
  const board = me.data?.puzzle ?? puzzle ?? null;

  /** One guess, with the sign-in gate in front of it. */
  async function submit(player: ChartPlayer): Promise<string | null> {
    if (!user) {
      void navigate({ to: '/auth/login' });
      return 'Sign in to play — your guesses are kept with your account.';
    }
    try {
      await guess.mutateAsync(player.id);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : 'That guess could not be submitted.';
    }
  }

  return (
    <div className="flex-1 bg-stone-200">
      <DashboardHeader
        userName={user?.name}
        userImage={user?.image}
        accentColor={accentColor}
        onSignOut={() => signOut.mutate(undefined, { onSuccess: () => navigate({ to: '/' }) })}
        active="games"
      />

      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 lg:py-8">
        <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link
              to="/games"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-navy transition-colors hover:text-brand-navyDark"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Mini games
            </Link>
            <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-stone-500">
              Daily · resets at midnight ET
            </span>
          </div>

          <div className="overflow-hidden rounded-xl border border-brand-line bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-brand-line bg-stone-50 px-5 py-2.5">
              <span className="whitespace-nowrap font-heading text-[11px] font-bold uppercase tracking-[0.22em] text-brand-navyDark">
                Shot Chart{board ? ` · #${board.number}` : ''}
              </span>
              <span className="whitespace-nowrap text-[10px] font-bold uppercase tracking-[0.14em] text-stone-400">
                Whose season is this?
              </span>
            </div>

            {board ? (
              <ShotChartBoard puzzle={board} onGuess={submit} pending={guess.isPending} />
            ) : (
              <div className="px-6 py-10 text-center text-sm text-stone-500">
                {puzzleLoading ? "Fetching today's chart…" : "Today's board could not be loaded."}
              </div>
            )}
          </div>

          {!user && board && !board.finished && (
            <p className="text-center text-[11px] text-stone-500">
              <Link
                to="/auth/login"
                className="font-semibold text-brand-navy underline-offset-2 hover:underline"
              >
                Sign in
              </Link>{' '}
              to keep your guesses and start a streak.
            </p>
          )}

          {me.data && me.data.stats.played > 0 && (
            <div className="grid gap-2 sm:grid-cols-3">
              <StatTile
                label="Streak"
                value={String(me.data.stats.streak)}
                caption="days running"
              />
              <StatTile
                label="Solved"
                value={String(me.data.stats.solved)}
                caption="boards all time"
              />
              <StatTile
                label="Average"
                value={me.data.stats.average === 0 ? '—' : me.data.stats.average.toFixed(1)}
                caption="guesses per solve"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatTile({ label, value, caption }: { label: string; value: string; caption: string }) {
  return (
    <div className="rounded-lg border border-brand-line bg-white px-4 py-3">
      <p className="text-[9px] font-bold uppercase tracking-[0.16em] text-stone-400">{label}</p>
      <p className="font-heading text-2xl font-bold leading-tight text-brand-ink">{value}</p>
      <p className="text-[10px] text-stone-500">{caption}</p>
    </div>
  );
}
