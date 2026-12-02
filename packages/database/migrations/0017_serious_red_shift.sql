CREATE TABLE "shot_chart_guesses" (
	"id" text PRIMARY KEY NOT NULL,
	"userId" text NOT NULL,
	"puzzleId" text NOT NULL,
	"guessOrder" integer NOT NULL,
	"guessedPlayerId" text NOT NULL,
	"correct" boolean NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "shot_chart_guesses_userId_puzzleId_guessOrder_key" UNIQUE("userId","puzzleId","guessOrder")
);
--> statement-breakpoint
CREATE TABLE "shot_chart_puzzles" (
	"id" text PRIMARY KEY NOT NULL,
	"puzzleDate" date NOT NULL,
	"puzzleNumber" integer NOT NULL,
	"seed" bigint NOT NULL,
	"playerId" text NOT NULL,
	"season" text NOT NULL,
	"chart" jsonb NOT NULL,
	"createdAt" timestamp (3) DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) DEFAULT now() NOT NULL,
	CONSTRAINT "shot_chart_puzzles_puzzleDate_key" UNIQUE("puzzleDate")
);
--> statement-breakpoint
ALTER TABLE "shot_chart_guesses" ADD CONSTRAINT "shot_chart_guesses_userId_users_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shot_chart_guesses" ADD CONSTRAINT "shot_chart_guesses_puzzleId_shot_chart_puzzles_id_fk" FOREIGN KEY ("puzzleId") REFERENCES "public"."shot_chart_puzzles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shot_chart_guesses" ADD CONSTRAINT "shot_chart_guesses_guessedPlayerId_players_id_fk" FOREIGN KEY ("guessedPlayerId") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shot_chart_puzzles" ADD CONSTRAINT "shot_chart_puzzles_playerId_players_id_fk" FOREIGN KEY ("playerId") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "shot_chart_guesses_userId_puzzleId_idx" ON "shot_chart_guesses" USING btree ("userId","puzzleId");--> statement-breakpoint
CREATE INDEX "shot_chart_puzzles_playerId_season_idx" ON "shot_chart_puzzles" USING btree ("playerId","season");