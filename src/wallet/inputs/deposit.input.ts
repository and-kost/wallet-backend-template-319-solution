import { Field, InputType, Int } from '@nestjs/graphql';
import { DecimalScalar } from '../scalars/decimal.scalar.js';

@InputType()
export class DepositInput {
  @Field(() => Int)
  accountId!: number;

  @Field(() => DecimalScalar)
  amount!: string;

  @Field(() => String, { nullable: true })
  idempotencyKey?: string;
}
