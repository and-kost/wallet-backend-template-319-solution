import { Field, Int, ObjectType } from '@nestjs/graphql';

@ObjectType('User')
export class UserModel {
  @Field(() => Int)
  id!: number;

  @Field(() => String)
  name!: string;
}
