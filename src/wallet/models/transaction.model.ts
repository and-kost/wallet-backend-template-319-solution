import { Field, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import { TransactionStatus } from '../../generated/prisma/client.js';
import { DecimalScalar } from '../scalars/decimal.scalar.js';

registerEnumType(TransactionStatus, {
  name: 'TransactionStatus',
});

@ObjectType('Transaction')
export class TransactionModel {
  @Field(() => Int)
  id!: number;

  @Field(() => Int, { nullable: true })
  accountFromId!: number | null;

  @Field(() => Int, { nullable: true })
  accountToId!: number | null;

  @Field(() => DecimalScalar)
  amount!: string;

  @Field(() => TransactionStatus)
  status!: TransactionStatus;

  @Field(() => Int, { nullable: true })
  parentId!: number | null;

  @Field(() => Date)
  createdAt!: Date;
}
