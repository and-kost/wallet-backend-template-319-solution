import { Injectable } from '@nestjs/common';
import DataLoader from 'dataloader';
import { TransactionModel } from './models/transaction.model.js';
import { WalletService } from './wallet.service.js';

export interface WalletLoaders {
  transactionsByAccountId: DataLoader<number, TransactionModel[]>;
}

export interface GraphQLContext {
  loaders: WalletLoaders;
}

@Injectable()
export class WalletLoadersFactory {
  constructor(private readonly walletService: WalletService) {}

  create(): WalletLoaders {
    return {
      transactionsByAccountId: new DataLoader<number, TransactionModel[]>(
        async (accountIds) => {
          const map =
            await this.walletService.getTransactionsByAccountIds(accountIds);
          return accountIds.map((id) => map.get(id) ?? []);
        },
      ),
    };
  }
}
