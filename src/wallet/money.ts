const MONEY_PATTERN = /^(-)?(\d+)(?:\.(\d{1,2}))?$/;
const MAX_INTEGER_DIGITS = 16; // Matches PostgreSQL NUMERIC(18, 2)

export function parseMoneyToCents(raw: string): bigint {
  const trimmed = raw.trim();
  const match = MONEY_PATTERN.exec(trimmed);
  if (!match) {
    throw new Error(
      `Invalid monetary amount "${raw}": expected decimal string with up to 2 decimal places`,
    );
  }

  const sign = match[1] === '-' ? -1n : 1n;
  const intPart = match[2];
  const fracPart = (match[3] ?? '').padEnd(2, '0');

  const normalizedInt = intPart.replace(/^0+(?=\d)/, '');
  if (normalizedInt.length > MAX_INTEGER_DIGITS) {
    throw new Error(
      `Invalid monetary amount "${raw}": exceeds NUMERIC(18, 2) precision`,
    );
  }

  const cents = BigInt(normalizedInt) * 100n + BigInt(fracPart);
  return sign * cents;
}

export function formatCentsToMoney(cents: bigint): string {
  const isNegative = cents < 0n;
  const abs = isNegative ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  return `${isNegative ? '-' : ''}${whole.toString()}.${frac}`;
}

export function formatMoney(value: string | { toString(): string }): string {
  const str = typeof value === 'string' ? value : value.toString();
  return formatCentsToMoney(parseMoneyToCents(str));
}

export function parsePositiveAmount(raw: string): string {
  const cents = parseMoneyToCents(raw);
  if (cents <= 0n) {
    throw new Error('Amount must be greater than zero');
  }
  return formatCentsToMoney(cents);
}

export function compareMoney(a: string, b: string): -1 | 0 | 1 {
  const left = parseMoneyToCents(a);
  const right = parseMoneyToCents(b);
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}
