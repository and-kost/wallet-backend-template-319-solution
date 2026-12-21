-- Convert monetary amounts from DOUBLE PRECISION to exact NUMERIC(18, 2)
ALTER TABLE "transactions"
  ALTER COLUMN "amount" TYPE NUMERIC(18, 2)
  USING ROUND("amount"::numeric, 2);

-- Default timestamp for newly inserted transactions
ALTER TABLE "transactions"
  ALTER COLUMN "created_at" SET DEFAULT CURRENT_TIMESTAMP;

-- Optional idempotency key for safe mutation retries across replicas
ALTER TABLE "transactions"
  ADD COLUMN "idempotency_key" TEXT;

CREATE UNIQUE INDEX "transactions_idempotency_key_key"
  ON "transactions"("idempotency_key");

-- Domain invariants enforced at the database level
ALTER TABLE "transactions"
  ADD CONSTRAINT "transactions_amount_positive" CHECK ("amount" > 0),
  ADD CONSTRAINT "transactions_has_account" CHECK ("account_from" IS NOT NULL OR "account_to" IS NOT NULL),
  ADD CONSTRAINT "transactions_distinct_accounts" CHECK (
    "account_from" IS NULL OR "account_to" IS NULL OR "account_from" <> "account_to"
  );

-- Synchronize SERIAL sequences after explicit-ID seed data
SELECT setval(
  pg_get_serial_sequence('"users"', 'id'),
  COALESCE((SELECT MAX("id") FROM "users"), 1)
);

SELECT setval(
  pg_get_serial_sequence('"accounts"', 'id'),
  COALESCE((SELECT MAX("id") FROM "accounts"), 1)
);

SELECT setval(
  pg_get_serial_sequence('"transactions"', 'id'),
  COALESCE((SELECT MAX("id") FROM "transactions"), 1)
);

-- Indexes for query, balance aggregation, and hold-resolution performance
CREATE INDEX "users_name_idx" ON "users"("name");
CREATE INDEX "accounts_user_id_idx" ON "accounts"("user_id");
CREATE INDEX "transactions_account_from_status_idx" ON "transactions"("account_from", "status");
CREATE INDEX "transactions_account_to_status_idx" ON "transactions"("account_to", "status");
CREATE INDEX "transactions_parent_id_idx" ON "transactions"("parent_id");
CREATE INDEX "transactions_created_at_idx" ON "transactions"("created_at");
