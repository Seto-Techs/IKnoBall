-- Shot Chart's numbering starts at the release that made it public.
--
-- The game was built against a 26 November epoch and the 0.6.0 cut went out on
-- 1 December, so the first board anyone could open carried #6 — five numbers
-- for days the game was not live. The epoch in `shotchart.service.ts` moves to
-- 1 December; this rewrites any board already published under the old one.
--
-- Safe to run whether or not a board exists: with no rows it does nothing, and
-- with a row it turns that board into #1. Guesses point at the puzzle's id, not
-- its number, so no history is touched.
UPDATE "shot_chart_puzzles"
SET "puzzleNumber" = ("puzzleDate" - DATE '2026-12-01') + 1;
