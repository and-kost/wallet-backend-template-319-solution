import { Module } from '@nestjs/common';
import { DecimalScalar } from './scalars/decimal.scalar.js';
import { WalletLoadersFactory } from './wallet.loaders.js';
import {
  AccountResolver,
  UserResolver,
  WalletMutationResolver,
} from './wallet.resolvers.js';
import { WalletService } from './wallet.service.js';

@Module({
  providers: [
    DecimalScalar,
    WalletService,
    WalletLoadersFactory,
    UserResolver,
    AccountResolver,
    WalletMutationResolver,
  ],
  exports: [WalletLoadersFactory],
})
export class WalletModule {}
