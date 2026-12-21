import { CustomScalar, Scalar } from '@nestjs/graphql';
import { GraphQLError, Kind, ValueNode } from 'graphql';
import { formatMoney } from '../money.js';

@Scalar('Decimal')
export class DecimalScalar implements CustomScalar<string, string> {
  description =
    'Exact fixed-point decimal monetary value with up to 2 fractional digits, serialized as a string (e.g. "123.45").';

  parseValue(value: unknown): string {
    if (typeof value === 'string') {
      return this.validate(value);
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return this.validate(value.toString());
    }
    throw new GraphQLError(
      'Decimal value must be a numeric string (e.g. "100.50")',
    );
  }

  serialize(value: unknown): string {
    if (typeof value === 'string') {
      return this.validate(value);
    }
    if (
      typeof value === 'object' &&
      value !== null &&
      'toString' in value &&
      typeof value.toString === 'function'
    ) {
      return this.validate((value as { toString(): string }).toString());
    }
    throw new GraphQLError('Decimal cannot serialize non-decimal value');
  }

  parseLiteral(ast: ValueNode): string {
    if (
      ast.kind === Kind.STRING ||
      ast.kind === Kind.INT ||
      ast.kind === Kind.FLOAT
    ) {
      return this.validate(ast.value);
    }
    throw new GraphQLError(
      'Decimal literal must be a string or numeric literal',
    );
  }

  private validate(raw: string): string {
    try {
      return formatMoney(raw);
    } catch (err) {
      throw new GraphQLError(
        err instanceof Error ? err.message : 'Invalid Decimal value',
      );
    }
  }
}
