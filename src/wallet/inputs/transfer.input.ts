import { Field, InputType, Int } from '@nestjs/graphql';
import { DecimalScalar } from '../scalars/decimal.scalar.js';

@InputType()
export class TransferInput {
  @Field(() => Int)
  fromAccountId!: number;

  @Field(() => Int)
  toAccountId!: number;

  @Field(() => DecimalScalar)
  amount!: string;

  @Field(() => String, { nullable: true })
  idempotencyKey?: string;
}
