import { MiddlewareConsumer, Module, NestModule, RequestMethod } from '@nestjs/common';
import { APP_FILTER, APP_PIPE, APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AdminController } from './admin.controller';
import { UserController } from './user.controller';
import { TeamsController } from './teams.controller';
import { StandingsController } from './standings.controller';
import { GamesController } from './games.controller';
import { PredictionsController } from './predictions.controller';
import { PredictionsModule } from './predictions.module';
import { InternalModule } from './internal/internal.module';
import { DiscordLinkModule } from './discord-link/discord-link.module';
import { ActivityModule } from './activity/activity.module';
import { LeadersController } from './leaders.controller';
import { SearchController } from './search.controller';
import { PlayersController } from './players.controller';
import { MinigamesController } from './minigames.controller';
import { MinigamesService } from './minigames.service';
import { ShotChartController } from './shotchart.controller';
import { ShotChartService } from './shotchart.service';
import { DatabaseModule } from './infrastructure/database/database.module';
import { EmailModule } from './infrastructure/email/email.module';
import { emailConfig } from './infrastructure/email/email.config';
import { RedisModule } from './infrastructure/redis/redis.module';
import { S3Module } from './infrastructure/s3/s3.module';
import { WinstonModule } from 'nest-winston';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { createAuth } from './infrastructure/better-auth/auth.config';
import { AuthRateLimitMiddleware } from './infrastructure/better-auth/rate-limit.middleware';
import { EmailService } from './infrastructure/email/email.service';
import { HttpExceptionFilter } from './common/filter/http-exception.filter';
import { createLoggerOptions } from './infrastructure/logger/logger.config';
import { ZodValidationPipe, ZodSerializerInterceptor } from 'nestjs-zod';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [emailConfig],
      envFilePath: ['.env', '../.env', '../../.env'],
    }),
    WinstonModule.forRoot(createLoggerOptions()),
    DatabaseModule,
    EmailModule,
    RedisModule,
    S3Module,
    // PredictionsService + OddsService live here now, so AppModule and the
    // /internal controllers share one instance of each.
    PredictionsModule,
    InternalModule,
    // Empty until chunk C5 fills it in.
    DiscordLinkModule,
    // The Discord Activity's sign-in: a Discord id in, a session token out.
    ActivityModule,
    AuthModule.forRootAsync({
      imports: [EmailModule],
      inject: [EmailService],
      useFactory: (email: EmailService) => ({ auth: createAuth(email) }),
    }),
  ],
  controllers: [
    AppController,
    AdminController,
    UserController,
    TeamsController,
    StandingsController,
    GamesController,
    PredictionsController,
    LeadersController,
    SearchController,
    PlayersController,
    MinigamesController,
    ShotChartController,
  ],
  providers: [
    AppService,
    MinigamesService,
    ShotChartService,
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
    { provide: APP_PIPE, useClass: ZodValidationPipe },
    { provide: APP_INTERCEPTOR, useClass: ZodSerializerInterceptor },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(AuthRateLimitMiddleware)
      .forRoutes(
        { path: '/auth/sign-up/email', method: RequestMethod.POST },
        { path: '/auth/sign-in/email', method: RequestMethod.POST },
        { path: '/auth/request-password-reset', method: RequestMethod.POST },
        { path: '/auth/send-verification-email', method: RequestMethod.POST },
      );
  }
}
