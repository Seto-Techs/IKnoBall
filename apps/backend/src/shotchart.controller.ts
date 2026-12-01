import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiProperty, ApiTags } from '@nestjs/swagger';
import { AllowAnonymous, Session, type UserSession } from '@thallesp/nestjs-better-auth';
import { response, type ApiResponse } from './common/http/response';
import { ApiDataResponse } from './common/openapi/response';
import {
  ShotChartService,
  type ChartAnswer,
  type ChartPlayerRef,
  type GuessOutcome,
  type GuessRow,
  type Reveal,
  type ShotChartBoard,
  type ShotChartPuzzle,
  type ShotChartStats,
  type ZoneStat,
} from './shotchart.service';

class ZoneStatResponse {
  @ApiProperty({ example: 'restrictedArea' })
  id!: string;

  @ApiProperty({ example: 240 })
  fga!: number;

  @ApiProperty({ example: 168 })
  fgm!: number;

  @ApiProperty({ example: 70, nullable: true })
  fgPct!: number | null;
}

class BoardResponse {
  @ApiProperty({ example: '2024-25', description: 'The season the chart is drawn from' })
  season!: string;

  @ApiProperty({ example: 1214 })
  totalFga!: number;

  @ApiProperty({ example: 592 })
  totalFgm!: number;

  @ApiProperty({
    type: ZoneStatResponse,
    isArray: true,
    description: 'Every zone, in taxonomy order',
  })
  zones!: ZoneStat[];

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'number', nullable: true },
    example: { restrictedArea: 67.1, deepThree: 29.1 },
    description:
      'League field-goal percentage per zone, over the same season. What colours the chart.',
  })
  leagueFgPct!: Record<string, number | null>;
}

class RevealResponse {
  @ApiProperty({
    example: 'rpg',
    enum: ['shooting', 'position', 'ppg', 'rpg', 'apg', 'team'],
    description: 'Which rung of the ladder this is',
  })
  kind!: string;

  @ApiProperty({ example: 'Rebounds' })
  label!: string;

  @ApiProperty({
    example: '8–10',
    description:
      'Formatted for display. Rates are banded on the server; only the shooting line is exact.',
  })
  value!: string;
}

class PlayerRefResponse {
  @ApiProperty({ example: '73360bcb-a8af-40cb-98ed-e920b48dfe8b' })
  id!: string;

  @ApiProperty({ example: '2544', description: 'NBA person id, for the headshot CDN' })
  externalId!: string;

  @ApiProperty({ example: 'LeBron James' })
  name!: string;
}

class TeamRefResponse {
  @ApiProperty({ example: 'CLE' })
  abbr!: string;

  @ApiProperty({ example: 'Cleveland Cavaliers' })
  name!: string;

  @ApiProperty({
    example: '#860038',
    nullable: true,
    description: "The club's primary colour, for the answer card's fill",
  })
  color!: string | null;
}

/**
 * The answer, once the board is over. Every field is withheld until then — the
 * puzzle payload carries none of these before `finished` is true.
 */
class AnswerResponse extends PlayerRefResponse {
  @ApiProperty({ example: '2023-24' })
  season!: string;

  @ApiProperty({ example: 26.6 })
  ppg!: number;

  @ApiProperty({ example: 5.1 })
  rpg!: number;

  @ApiProperty({ example: 6.0 })
  apg!: number;

  @ApiProperty({ example: '6-2' })
  height!: string;

  @ApiProperty({ type: TeamRefResponse, nullable: true })
  team!: { abbr: string; name: string; color: string | null } | null;
}

class GuessRowResponse extends PlayerRefResponse {
  @ApiProperty({ example: false })
  correct!: boolean;
}

class PuzzleResponse {
  @ApiProperty({ example: 12 })
  number!: number;

  @ApiProperty({ example: '2026-12-01' })
  date!: string;

  @ApiProperty({ example: 6 })
  maxGuesses!: number;

  @ApiProperty({ type: BoardResponse })
  board!: ShotChartBoard;

  @ApiProperty({
    type: RevealResponse,
    isArray: true,
    description: 'Clues earned so far, in ladder order. Empty before the first miss.',
  })
  reveals!: Reveal[];

  @ApiProperty({
    example: 2,
    description: 'Guesses spent, so a reopened tab resumes at the right rung',
  })
  guesses!: number;

  @ApiProperty({ example: false })
  finished!: boolean;

  @ApiProperty({
    type: AnswerResponse,
    nullable: true,
    description: 'The answer, and only once the board is finished',
  })
  answer!: ChartAnswer | null;

  @ApiProperty({ type: GuessRowResponse, isArray: true })
  history!: GuessRow[];
}

class GuessResponse {
  @ApiProperty({ example: false })
  correct!: boolean;

  @ApiProperty({
    type: RevealResponse,
    nullable: true,
    description: 'The rung this miss just added, or null on a hit or a final miss',
  })
  unlocked!: Reveal | null;

  @ApiProperty({ type: PuzzleResponse })
  puzzle!: ShotChartPuzzle;
}

class StatsResponse {
  @ApiProperty({ example: 4 })
  streak!: number;

  @ApiProperty({ example: 31 })
  played!: number;

  @ApiProperty({ example: 24 })
  solved!: number;

  @ApiProperty({ example: 3.4, description: 'Guesses per solve, mean' })
  average!: number;

  @ApiProperty({
    example: [1, 3, 6, 8, 5, 1],
    type: [Number],
    description: 'Solve counts by guess number, index 0 being a first-guess hit',
  })
  distribution!: number[];
}

class MeResponse {
  @ApiProperty({ type: PuzzleResponse })
  puzzle!: ShotChartPuzzle;

  @ApiProperty({ type: StatsResponse })
  stats!: ShotChartStats;
}

class GuessDto {
  @ApiProperty({ example: '73360bcb-a8af-40cb-98ed-e920b48dfe8b' })
  playerId!: string;
}

/**
 * Shot Chart: name the player from one season of his shot chart.
 *
 * Playing needs a session, because six guesses only mean something if the count
 * lives somewhere the client cannot edit. The board is public for the same
 * reason LeBronnect's is: the chart is the advertisement, and a locked card with
 * a blurred court is a worse front door than the puzzle itself. Nothing in the
 * public payload identifies the shooter — the answer is added to the response
 * only once the viewer's own board is finished.
 */
@ApiTags('Minigames')
@Controller('minigames/shot-chart')
export class ShotChartController {
  constructor(private readonly shotchart: ShotChartService) {}

  @Get('puzzle')
  // Public so the shelf can draw today's chart before there is a session. The
  // payload carries the clue and never the answer.
  @AllowAnonymous()
  @ApiOperation({ summary: "Today's shot chart — the season and the board, never the answer" })
  @ApiDataResponse(PuzzleResponse, HttpStatus.OK, 'Puzzle fetched.', 'Puzzle fetched.')
  async puzzle(@Session() session: UserSession): Promise<ApiResponse<ShotChartPuzzle>> {
    const userId = (session?.user?.id as string | undefined) ?? null;
    return response(true, 'Puzzle fetched.', await this.shotchart.getPuzzle(userId));
  }

  @Get('players')
  @AllowAnonymous()
  @ApiOperation({ summary: 'Name search restricted to players who appear on a board' })
  @ApiDataResponse(PlayerRefResponse, HttpStatus.OK, 'Players fetched.', 'Players fetched.', true)
  async players(@Query('q') q?: string): Promise<ApiResponse<ChartPlayerRef[]>> {
    return response(true, 'Players fetched.', await this.shotchart.searchPlayers(q ?? ''));
  }

  @Post('guess')
  @ApiOperation({
    summary: 'Submit one guess; returns the board with the next clue if it was wrong',
  })
  @ApiDataResponse(GuessResponse, HttpStatus.CREATED, 'Guess recorded.', 'Guess recorded.')
  async guess(
    @Session() session: UserSession,
    @Body() body: GuessDto,
  ): Promise<ApiResponse<GuessOutcome>> {
    const playerId = body?.playerId;
    if (typeof playerId !== 'string' || playerId.length === 0) {
      throw new BadRequestException('playerId is required');
    }
    const outcome = await this.shotchart.guess(session.user.id as string, playerId);
    return response(true, outcome.correct ? 'Correct.' : 'Not quite.', outcome);
  }

  @Get('me')
  @ApiOperation({ summary: "Today's board with the viewer's progress, plus their record" })
  @ApiDataResponse(MeResponse, HttpStatus.OK, 'Result fetched.', 'Result fetched.')
  async me(@Session() session: UserSession): Promise<ApiResponse<MeResponse>> {
    const userId = session.user.id as string;
    const [puzzle, stats] = await Promise.all([
      this.shotchart.getPuzzle(userId),
      this.shotchart.stats(userId),
    ]);
    return response(true, 'Result fetched.', { puzzle, stats });
  }
}
