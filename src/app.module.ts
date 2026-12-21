import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { GraphQLModule } from '@nestjs/graphql';
import { AppResolver } from './app.resolver.js';
import { HealthController } from './health/health.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';
import {
  GraphQLContext,
  WalletLoadersFactory,
} from './wallet/wallet.loaders.js';
import { WalletModule } from './wallet/wallet.module.js';

@Module({
  imports: [
    PrismaModule,
    WalletModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      imports: [WalletModule],
      inject: [WalletLoadersFactory],
      useFactory: (loadersFactory: WalletLoadersFactory) => ({
        autoSchemaFile: true,
        playground: false,
        plugins: [ApolloServerPluginLandingPageLocalDefault()],
        context: (): GraphQLContext => ({
          loaders: loadersFactory.create(),
        }),
      }),
    }),
  ],
  controllers: [HealthController],
  providers: [AppResolver],
})
export class AppModule {}
