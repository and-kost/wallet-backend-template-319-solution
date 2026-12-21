import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  Transaction,
  TransactionStatus,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DepositInput } from './inputs/deposit.input.js';
import { TransferInput } from './inputs/transfer.input.js';
import { WithdrawInput } from './inputs/withdraw.input.js';
import { AccountModel } from './models/account.model.js';
import { MonthlyStatModel } from './models/monthly-stat.model.js';
import { TransactionModel } from './models/transaction.model.js';
import { UserModel } from './models/user.model.js';
import { compareMoney, formatMoney, parsePositiveAmount } from './money.js';

interface AccountBalanceRow {
  id: number;
  currency: string;
  balance: string;
  available: string;
}

interface MonthlyStatRow {
  month: string;
  currency: string;
  income: string;
  expense: string;
  count: number;
}

interface LockedAccountRow {
  id: number;
  currency: string;
}

interface AvailableRow {
  available: string;
}

@Injectable()
export class WalletService {
  constructor(private readonly prisma: PrismaService) {}

  async findUserByName(name: string): Promise<UserModel | null> {
    const user = await this.prisma.user.findFirst({
      where: { name },
      orderBy: { id: 'asc' },
      select: { id: true, name: true },
    });
    return user;
  }

  async getAccountsWithBalances(userId: number): Promise<AccountModel[]> {
    const rows = await this.prisma.$queryRaw<AccountBalanceRow[]>`
      WITH user_accounts AS (
        SELECT id, currency
        FROM accounts
        WHERE user_id = ${userId}
      ),
      settled AS (
        SELECT account_id, SUM(delta) AS balance
        FROM (
          SELECT account_to AS account_id, amount AS delta
          FROM transactions
          WHERE status = 'COMPLETED'
            AND account_to IN (SELECT id FROM user_accounts)
          UNION ALL
          SELECT account_from AS account_id, -amount AS delta
          FROM transactions
          WHERE status = 'COMPLETED'
            AND account_from IN (SELECT id FROM user_accounts)
        ) s
        GROUP BY account_id
      ),
      active_holds AS (
        SELECT t.account_from AS account_id, SUM(t.amount) AS held
        FROM transactions t
        WHERE t.status = 'HELD'
          AND t.account_from IN (SELECT id FROM user_accounts)
          AND NOT EXISTS (
            SELECT 1
            FROM transactions c
            WHERE c.parent_id = t.id
              AND c.status IN ('COMPLETED', 'FAILED')
          )
        GROUP BY t.account_from
      )
      SELECT
        a.id,
        TRIM(a.currency) AS currency,
        COALESCE(s.balance, 0)::numeric(18, 2)::text AS balance,
        (COALESCE(s.balance, 0) - COALESCE(h.held, 0))::numeric(18, 2)::text AS available
      FROM user_accounts a
      LEFT JOIN settled s ON s.account_id = a.id
      LEFT JOIN active_holds h ON h.account_id = a.id
      ORDER BY a.id ASC
    `;

    return rows.map((row) => ({
      id: row.id,
      currency: row.currency,
      balance: formatMoney(row.balance),
      available: formatMoney(row.available),
    }));
  }

  async getTransactionsByAccountIds(
    accountIds: readonly number[],
  ): Promise<Map<number, TransactionModel[]>> {
    const result = new Map<number, TransactionModel[]>();
    for (const id of accountIds) {
      result.set(id, []);
    }

    if (accountIds.length === 0) {
      return result;
    }

    const uniqueIds = [...new Set(accountIds)];
    const rows = await this.prisma.transaction.findMany({
      where: {
        OR: [
          { accountFromId: { in: uniqueIds } },
          { accountToId: { in: uniqueIds } },
        ],
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    for (const tx of rows) {
      const mapped = this.toTransactionModel(tx);
      if (tx.accountFromId !== null && result.has(tx.accountFromId)) {
        result.get(tx.accountFromId)!.push(mapped);
      }
      if (
        tx.accountToId !== null &&
        tx.accountToId !== tx.accountFromId &&
        result.has(tx.accountToId)
      ) {
        result.get(tx.accountToId)!.push(mapped);
      }
    }

    return result;
  }

  async getMonthlyStats(
    userId: number,
    currency?: string,
  ): Promise<MonthlyStatModel[]> {
    const currencyFilter = currency ? currency.trim().toUpperCase() : null;

    const rows = await this.prisma.$queryRaw<MonthlyStatRow[]>`
      WITH RECURSIVE
      user_accounts AS (
        SELECT id, TRIM(currency) AS currency
        FROM accounts
        WHERE user_id = ${userId}
      ),
      user_txs AS (
        SELECT
          t.id,
          t.account_from,
          t.account_to,
          t.amount,
          t.parent_id,
          t.created_at,
          COALESCE(ua_from.currency, ua_to.currency) AS currency,
          (ua_from.id IS NOT NULL) AS is_outgoing,
          (ua_to.id IS NOT NULL) AS is_incoming
        FROM transactions t
        LEFT JOIN user_accounts ua_from ON ua_from.id = t.account_from
        LEFT JOIN user_accounts ua_to ON ua_to.id = t.account_to
        WHERE t.status = 'COMPLETED'
          AND (
            t.account_from IN (SELECT id FROM user_accounts)
            OR t.account_to IN (SELECT id FROM user_accounts)
          )
          AND NOT (ua_from.id IS NOT NULL AND ua_to.id IS NOT NULL)
          AND (${currencyFilter}::text IS NULL OR COALESCE(ua_from.currency, ua_to.currency) = ${currencyFilter})
      ),
      ancestors AS (
        SELECT
          ut.id AS leaf_id,
          ut.id AS curr_id,
          ut.parent_id AS next_parent_id,
          ut.account_from AS curr_account_from,
          ut.account_to AS curr_account_to,
          0 AS depth
        FROM user_txs ut

        UNION ALL

        SELECT
          a.leaf_id,
          p.id AS curr_id,
          p.parent_id AS next_parent_id,
          p.account_from AS curr_account_from,
          p.account_to AS curr_account_to,
          a.depth + 1 AS depth
        FROM ancestors a
        JOIN transactions p ON p.id = a.next_parent_id
        WHERE p.status = 'COMPLETED'
          AND a.depth < 20
      ),
      roots AS (
        SELECT DISTINCT ON (a.leaf_id)
          a.leaf_id,
          a.curr_account_from AS root_account_from,
          a.curr_account_to AS root_account_to
        FROM ancestors a
        LEFT JOIN transactions p
          ON p.id = a.next_parent_id AND p.status = 'COMPLETED'
        WHERE p.id IS NULL
        ORDER BY a.leaf_id, a.depth DESC
      )
      SELECT
        to_char(ut.created_at AT TIME ZONE 'UTC', 'YYYY-MM') AS month,
        ut.currency,
        COALESCE(SUM(
          CASE
            WHEN root_ua_to.id IS NOT NULL AND ut.is_incoming THEN ut.amount
            WHEN root_ua_to.id IS NOT NULL AND ut.is_outgoing THEN -ut.amount
            ELSE 0
          END
        ), 0)::numeric(18, 2)::text AS income,
        COALESCE(SUM(
          CASE
            WHEN root_ua_from.id IS NOT NULL AND ut.is_outgoing THEN ut.amount
            WHEN root_ua_from.id IS NOT NULL AND ut.is_incoming THEN -ut.amount
            ELSE 0
          END
        ), 0)::numeric(18, 2)::text AS expense,
        COUNT(*)::int AS count
      FROM user_txs ut
      JOIN roots r ON r.leaf_id = ut.id
      LEFT JOIN user_accounts root_ua_from ON root_ua_from.id = r.root_account_from
      LEFT JOIN user_accounts root_ua_to ON root_ua_to.id = r.root_account_to
      GROUP BY month, ut.currency
      ORDER BY month ASC, ut.currency ASC
    `;

    return rows.map((row) => ({
      month: row.month,
      currency: row.currency,
      income: formatMoney(row.income),
      expense: formatMoney(row.expense),
      count: Number(row.count),
    }));
  }

  async deposit(input: DepositInput): Promise<TransactionModel> {
    this.validateAccountId(input.accountId, 'accountId');
    const amount = this.validatePositiveAmount(input.amount);
    const idempotencyKey = this.normalizeIdempotencyKey(input.idempotencyKey);

    return this.executeWithIdempotencyRetry(
      idempotencyKey,
      { accountFromId: null, accountToId: input.accountId, amount },
      () =>
        this.prisma.$transaction(async (tx) => {
          const accounts = await this.lockAccounts(tx, [input.accountId]);
          if (accounts.length === 0) {
            throw new NotFoundException(`Account ${input.accountId} not found`);
          }

          if (idempotencyKey) {
            const existing = await this.findMatchingIdempotentTx(
              tx,
              idempotencyKey,
              { accountFromId: null, accountToId: input.accountId, amount },
            );
            if (existing) return existing;
          }

          const created = await tx.transaction.create({
            data: {
              accountFromId: null,
              accountToId: input.accountId,
              amount: new Prisma.Decimal(amount),
              status: TransactionStatus.COMPLETED,
              idempotencyKey,
            },
          });

          return this.toTransactionModel(created);
        }),
    );
  }

  async withdraw(input: WithdrawInput): Promise<TransactionModel> {
    this.validateAccountId(input.accountId, 'accountId');
    const amount = this.validatePositiveAmount(input.amount);
    const idempotencyKey = this.normalizeIdempotencyKey(input.idempotencyKey);

    return this.executeWithIdempotencyRetry(
      idempotencyKey,
      { accountFromId: input.accountId, accountToId: null, amount },
      () =>
        this.prisma.$transaction(async (tx) => {
          const accounts = await this.lockAccounts(tx, [input.accountId]);
          if (accounts.length === 0) {
            throw new NotFoundException(`Account ${input.accountId} not found`);
          }

          if (idempotencyKey) {
            const existing = await this.findMatchingIdempotentTx(
              tx,
              idempotencyKey,
              { accountFromId: input.accountId, accountToId: null, amount },
            );
            if (existing) return existing;
          }

          const available = await this.getAccountAvailable(tx, input.accountId);
          if (compareMoney(available, amount) < 0) {
            throw new BadRequestException(
              `Insufficient available funds on account ${input.accountId} (available: ${available})`,
            );
          }

          const created = await tx.transaction.create({
            data: {
              accountFromId: input.accountId,
              accountToId: null,
              amount: new Prisma.Decimal(amount),
              status: TransactionStatus.COMPLETED,
              idempotencyKey,
            },
          });

          return this.toTransactionModel(created);
        }),
    );
  }

  async transfer(input: TransferInput): Promise<TransactionModel> {
    this.validateAccountId(input.fromAccountId, 'fromAccountId');
    this.validateAccountId(input.toAccountId, 'toAccountId');
    if (input.fromAccountId === input.toAccountId) {
      throw new BadRequestException('Cannot transfer to the same account');
    }

    const amount = this.validatePositiveAmount(input.amount);
    const idempotencyKey = this.normalizeIdempotencyKey(input.idempotencyKey);

    return this.executeWithIdempotencyRetry(
      idempotencyKey,
      {
        accountFromId: input.fromAccountId,
        accountToId: input.toAccountId,
        amount,
      },
      () =>
        this.prisma.$transaction(async (tx) => {
          const accounts = await this.lockAccounts(tx, [
            input.fromAccountId,
            input.toAccountId,
          ]);
          const byId = new Map(accounts.map((a) => [a.id, a]));
          const fromAccount = byId.get(input.fromAccountId);
          const toAccount = byId.get(input.toAccountId);

          if (!fromAccount) {
            throw new NotFoundException(
              `Source account ${input.fromAccountId} not found`,
            );
          }
          if (!toAccount) {
            throw new NotFoundException(
              `Destination account ${input.toAccountId} not found`,
            );
          }
          if (fromAccount.currency !== toAccount.currency) {
            throw new BadRequestException(
              `Currency mismatch: cannot transfer from ${fromAccount.currency} to ${toAccount.currency}`,
            );
          }

          if (idempotencyKey) {
            const existing = await this.findMatchingIdempotentTx(
              tx,
              idempotencyKey,
              {
                accountFromId: input.fromAccountId,
                accountToId: input.toAccountId,
                amount,
              },
            );
            if (existing) return existing;
          }

          const available = await this.getAccountAvailable(
            tx,
            input.fromAccountId,
          );
          if (compareMoney(available, amount) < 0) {
            throw new BadRequestException(
              `Insufficient available funds on account ${input.fromAccountId} (available: ${available})`,
            );
          }

          const created = await tx.transaction.create({
            data: {
              accountFromId: input.fromAccountId,
              accountToId: input.toAccountId,
              amount: new Prisma.Decimal(amount),
              status: TransactionStatus.COMPLETED,
              idempotencyKey,
            },
          });

          return this.toTransactionModel(created);
        }),
    );
  }

  private async lockAccounts(
    tx: Prisma.TransactionClient,
    accountIds: number[],
  ): Promise<LockedAccountRow[]> {
    // Always lock account rows in deterministic ascending ID order to prevent deadlocks
    // when concurrent transfers operate on the same pair of accounts in opposite directions.
    const sortedUnique = [...new Set(accountIds)].sort((a, b) => a - b);
    return tx.$queryRaw<LockedAccountRow[]>`
      SELECT id, TRIM(currency) AS currency
      FROM accounts
      WHERE id IN (${Prisma.join(sortedUnique)})
      ORDER BY id ASC
      FOR UPDATE
    `;
  }

  private async getAccountAvailable(
    tx: Prisma.TransactionClient,
    accountId: number,
  ): Promise<string> {
    const [row] = await tx.$queryRaw<AvailableRow[]>`
      WITH settled AS (
        SELECT COALESCE(SUM(delta), 0) AS balance
        FROM (
          SELECT amount AS delta
          FROM transactions
          WHERE status = 'COMPLETED' AND account_to = ${accountId}
          UNION ALL
          SELECT -amount AS delta
          FROM transactions
          WHERE status = 'COMPLETED' AND account_from = ${accountId}
        ) s
      ),
      active_holds AS (
        SELECT COALESCE(SUM(t.amount), 0) AS held
        FROM transactions t
        WHERE t.status = 'HELD'
          AND t.account_from = ${accountId}
          AND NOT EXISTS (
            SELECT 1
            FROM transactions c
            WHERE c.parent_id = t.id
              AND c.status IN ('COMPLETED', 'FAILED')
          )
      )
      SELECT (settled.balance - active_holds.held)::numeric(18, 2)::text AS available
      FROM settled, active_holds
    `;
    return formatMoney(row?.available ?? '0.00');
  }

  private async findMatchingIdempotentTx(
    tx: Prisma.TransactionClient | PrismaService,
    idempotencyKey: string,
    expected: {
      accountFromId: number | null;
      accountToId: number | null;
      amount: string;
    },
  ): Promise<TransactionModel | null> {
    const existing = await tx.transaction.findUnique({
      where: { idempotencyKey },
    });
    if (!existing) {
      return null;
    }

    const sameParams =
      existing.accountFromId === expected.accountFromId &&
      existing.accountToId === expected.accountToId &&
      formatMoney(existing.amount) === expected.amount;

    if (!sameParams) {
      throw new ConflictException(
        'idempotencyKey was already used with different parameters',
      );
    }

    return this.toTransactionModel(existing);
  }

  private async executeWithIdempotencyRetry(
    idempotencyKey: string | null,
    expected: {
      accountFromId: number | null;
      accountToId: number | null;
      amount: string;
    },
    operation: () => Promise<TransactionModel>,
  ): Promise<TransactionModel> {
    try {
      return await operation();
    } catch (err) {
      if (
        idempotencyKey &&
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        const existing = await this.findMatchingIdempotentTx(
          this.prisma,
          idempotencyKey,
          expected,
        );
        if (existing) {
          return existing;
        }
      }
      throw err;
    }
  }

  private validateAccountId(value: number, fieldName: string): void {
    if (!Number.isInteger(value) || value <= 0) {
      throw new BadRequestException(`${fieldName} must be a positive integer`);
    }
  }

  private validatePositiveAmount(raw: string): string {
    try {
      return parsePositiveAmount(raw);
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid amount',
      );
    }
  }

  private normalizeIdempotencyKey(raw?: string): string | null {
    if (raw === undefined || raw === null) {
      return null;
    }
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new BadRequestException(
        'idempotencyKey must be a non-empty string',
      );
    }
    if (trimmed.length > 128) {
      throw new BadRequestException(
        'idempotencyKey must be at most 128 characters',
      );
    }
    return trimmed;
  }

  private toTransactionModel(tx: Transaction): TransactionModel {
    return {
      id: tx.id,
      accountFromId: tx.accountFromId,
      accountToId: tx.accountToId,
      amount: formatMoney(tx.amount),
      status: tx.status,
      parentId: tx.parentId,
      createdAt: tx.createdAt,
    };
  }
}
