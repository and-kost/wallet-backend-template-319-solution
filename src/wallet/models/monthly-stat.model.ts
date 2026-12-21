import { Field, Int, ObjectType } from '@nestjs/graphql';
import { DecimalScalar } from '../scalars/decimal.scalar.js';

@ObjectType('MonthlyStat')
export class MonthlyStatModel {
  @Field(() => String)
  month!: string;

  @Field(() => String)
  currency!: string;

  @Field(() => DecimalScalar)
  income!: string;

  @Field(() => DecimalScalar)
  expense!: string;

  @Field(() => Int)
  count!: number;
}
