import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TransactionStatus } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { WalletService } from './wallet.service.js';

function createMockPrisma(handlers: {
  lockResult?: Array<{ id: number; currency: string }>;
  availableResult?: string;
  existingIdempotent?: {
    id: number;
    accountFromId: number | null;
    accountToId: number | null;
    amount: Prisma.Decimal;
    status: TransactionStatus;
    parentId: number | null;
    idempotencyKey: string | null;
    createdAt: Date;
  } | null;
}) {
  const lockedSqlQueries: string[] = [];
  let createdRecord: Record<string, unknown> | null = null;
  let queryCall = 0;

  const tx = {
    $queryRaw: (strings: TemplateStringsArray) => {
      const sql = strings.join('?');
      lockedSqlQueries.push(sql);
      queryCall += 1;
      if (queryCall === 1) {
        return Promise.resolve(handlers.lockResult ?? []);
      }
      return Promise.resolve([
        { available: handlers.availableResult ?? '0.00' },
      ]);
    },
    transaction: {
      findUnique: () => Promise.resolve(handlers.existingIdempotent ?? null),
      create: ({ data }: { data: Record<string, unknown> }) => {
        createdRecord = data;
        return Promise.resolve({
          id: 71,
          accountFromId: (data.accountFromId as number | null) ?? null,
          accountToId: (data.accountToId as number | null) ?? null,
          amount: data.amount as Prisma.Decimal,
          status: data.status as TransactionStatus,
          parentId: null,
          idempotencyKey: (data.idempotencyKey as string | null) ?? null,
          createdAt: new Date('2026-12-17T00:00:00.000Z'),
        });
      },
    },
  };

  const prisma = {
    $transaction: <T>(fn: (client: typeof tx) => Promise<T>) => fn(tx),
  } as unknown as PrismaService;

  return {
    prisma,
    lockedSqlQueries,
    getCreated: () => createdRecord,
  };
}

void describe('WalletService validation and mutations', async () => {
  await it('rejects non-positive amounts before touching the database', async () => {
    const { prisma } = createMockPrisma({});
    const service = new WalletService(prisma);

    await assert.rejects(
      () => service.deposit({ accountId: 101, amount: '0.00' }),
      BadRequestException,
    );
    await assert.rejects(
      () => service.withdraw({ accountId: 101, amount: '-5.00' }),
      BadRequestException,
    );
    await assert.rejects(
      () =>
        service.transfer({
          fromAccountId: 101,
          toAccountId: 102,
          amount: '0',
        }),
      BadRequestException,
    );
  });

  await it('rejects transfers to the same account', async () => {
    const { prisma } = createMockPrisma({});
    const service = new WalletService(prisma);

    await assert.rejects(
      () =>
        service.transfer({
          fromAccountId: 101,
          toAccountId: 101,
          amount: '10.00',
        }),
      BadRequestException,
    );
  });

  await it('rejects cross-currency transfers', async () => {
    const { prisma } = createMockPrisma({
      lockResult: [
        { id: 101, currency: 'USD' },
        { id: 103, currency: 'EUR' },
      ],
    });
    const service = new WalletService(prisma);

    await assert.rejects(
      () =>
        service.transfer({
          fromAccountId: 101,
          toAccountId: 103,
          amount: '10.00',
        }),
      BadRequestException,
    );
  });

  await it('rejects withdrawal when available balance is insufficient', async () => {
    const { prisma } = createMockPrisma({
      lockResult: [{ id: 101, currency: 'USD' }],
      availableResult: '50.00',
    });
    const service = new WalletService(prisma);

    await assert.rejects(
      () => service.withdraw({ accountId: 101, amount: '50.01' }),
      BadRequestException,
    );
  });

  await it('rejects deposit to a missing account', async () => {
    const { prisma } = createMockPrisma({ lockResult: [] });
    const service = new WalletService(prisma);

    await assert.rejects(
      () => service.deposit({ accountId: 9999, amount: '10.00' }),
      NotFoundException,
    );
  });

  await it('locks accounts with FOR UPDATE and creates a completed transfer', async () => {
    const { prisma, lockedSqlQueries, getCreated } = createMockPrisma({
      lockResult: [
        { id: 101, currency: 'USD' },
        { id: 201, currency: 'USD' },
      ],
      availableResult: '100.00',
    });
    const service = new WalletService(prisma);

    const tx = await service.transfer({
      fromAccountId: 201,
      toAccountId: 101,
      amount: '40.50',
      idempotencyKey: 'tx-1',
    });

    assert.equal(tx.id, 71);
    assert.equal(tx.amount, '40.50');
    assert.equal(tx.status, TransactionStatus.COMPLETED);
    assert.match(lockedSqlQueries[0] ?? '', /ORDER BY id ASC\s+FOR UPDATE/);
    assert.equal(getCreated()?.idempotencyKey, 'tx-1');
  });

  await it('returns existing transaction when idempotencyKey matches parameters', async () => {
    const existing = {
      id: 42,
      accountFromId: null,
      accountToId: 101,
      amount: new Prisma.Decimal('25.00'),
      status: TransactionStatus.COMPLETED,
      parentId: null,
      idempotencyKey: 'dep-42',
      createdAt: new Date('2026-12-17T00:00:00.000Z'),
    };
    const { prisma, getCreated } = createMockPrisma({
      lockResult: [{ id: 101, currency: 'USD' }],
      existingIdempotent: existing,
    });
    const service = new WalletService(prisma);

    const result = await service.deposit({
      accountId: 101,
      amount: '25.00',
      idempotencyKey: 'dep-42',
    });

    assert.equal(result.id, 42);
    assert.equal(result.amount, '25.00');
    assert.equal(getCreated(), null);
  });

  await it('throws ConflictException if idempotencyKey is reused with different parameters', async () => {
    const existing = {
      id: 42,
      accountFromId: null,
      accountToId: 101,
      amount: new Prisma.Decimal('25.00'),
      status: TransactionStatus.COMPLETED,
      parentId: null,
      idempotencyKey: 'dep-42',
      createdAt: new Date('2026-12-17T00:00:00.000Z'),
    };
    const { prisma } = createMockPrisma({
      lockResult: [{ id: 101, currency: 'USD' }],
      existingIdempotent: existing,
    });
    const service = new WalletService(prisma);

    await assert.rejects(
      () =>
        service.deposit({
          accountId: 101,
          amount: '99.00',
          idempotencyKey: 'dep-42',
        }),
      ConflictException,
    );
  });
});
