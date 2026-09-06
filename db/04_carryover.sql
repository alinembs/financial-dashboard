-- db/04_carryover.sql — idempotente, reexecutável
-- Marca resgates do porquinho que viram receita usável do mês.
ALTER TABLE savings_transactions
  ADD COLUMN IF NOT EXISTS to_usable BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN savings_transactions.to_usable IS
  'TRUE = resgate confirmado como receita usável do mês; depósitos sempre FALSE';
