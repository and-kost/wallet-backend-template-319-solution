import { Field, Int, ObjectType } from '@nestjs/graphql';
import { DecimalScalar } from '../scalars/decimal.scalar.js';

@ObjectType('Account')
export class AccountModel {
  @Field(() => Int)
  id!: number;

  @Field(() => String)
  currency!: string;

  @Field(() => DecimalScalar)
  balance!: string;

  @Field(() => DecimalScalar)
  available!: string;
}
