import {
  Args,
  Context,
  Mutation,
  Parent,
  Query,
  ResolveField,
  Resolver,
} from '@nestjs/graphql';
import { DepositInput } from './inputs/deposit.input.js';
import { TransferInput } from './inputs/transfer.input.js';
import { WithdrawInput } from './inputs/withdraw.input.js';
import { AccountModel } from './models/account.model.js';
import { MonthlyStatModel } from './models/monthly-stat.model.js';
import { TransactionModel } from './models/transaction.model.js';
import { UserModel } from './models/user.model.js';
import type { GraphQLContext } from './wallet.loaders.js';
import { WalletService } from './wallet.service.js';

@Resolver(() => UserModel)
export class UserResolver {
  constructor(private readonly walletService: WalletService) {}

  @Query(() => UserModel, { nullable: true })
  user(@Args('name') name: string): Promise<UserModel | null> {
    return this.walletService.findUserByName(name);
  }

  @ResolveField(() => [AccountModel])
  accounts(@Parent() user: UserModel): Promise<AccountModel[]> {
    return this.walletService.getAccountsWithBalances(user.id);
  }

  @ResolveField(() => [MonthlyStatModel])
  monthlyStats(
    @Parent() user: UserModel,
    @Args('currency', { nullable: true }) currency?: string,
  ): Promise<MonthlyStatModel[]> {
    return this.walletService.getMonthlyStats(user.id, currency);
  }
}

@Resolver(() => AccountModel)
export class AccountResolver {
  @ResolveField(() => [TransactionModel])
  transactions(
    @Parent() account: AccountModel,
    @Context() ctx: GraphQLContext,
  ): Promise<TransactionModel[]> {
    return ctx.loaders.transactionsByAccountId.load(account.id);
  }
}

@Resolver()
export class WalletMutationResolver {
  constructor(private readonly walletService: WalletService) {}

  @Mutation(() => TransactionModel)
  deposit(@Args('input') input: DepositInput): Promise<TransactionModel> {
    return this.walletService.deposit(input);
  }

  @Mutation(() => TransactionModel)
  withdraw(@Args('input') input: WithdrawInput): Promise<TransactionModel> {
    return this.walletService.withdraw(input);
  }

  @Mutation(() => TransactionModel)
  transfer(@Args('input') input: TransferInput): Promise<TransactionModel> {
    return this.walletService.transfer(input);
  }
}
