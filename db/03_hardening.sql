-- ============================================================
-- HARDENING — Segurança, integridade e concorrência
-- Executar APÓS init.sql (01) e 02_expand.sql, nesta ordem:
--   01 init.sql → 02_expand.sql → 03_hardening.sql
-- Idempotente: pode ser reexecutado com segurança.
-- PostgreSQL 15
-- ------------------------------------------------------------
-- RUNBOOK:
--   Fresh clone (compose): montado automaticamente em
--     ./db/03_hardening.sql:/docker-entrypoint-initdb.d/04_hardening.sql
--     (após 01_init.sql, 02_seeds.sql, 03_expand.sql).
--     Ordem de execução no initdb: init → 02_expand → 03_hardening.
--   DB existente (aplicar manualmente, idempotente):
--     psql $DATABASE_URL -f db/03_hardening.sql
--   AVISO dedup: os UNIQUE parciais uq_*_user_name falham se houver
--     duplicatas (user_id, name) pré-existentes. Rode os SELECTs de
--     detecção da seção 2 e remova/fusione duplicatas ANTES de aplicar.
-- ============================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ─────────────────────────────────────────────────────────────
-- 1. refresh_tokens — persiste refresh JWT (substitui Set em memória)
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  jti        TEXT        NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked    BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user_id
  ON refresh_tokens (user_id);

-- Limpeza opcional de tokens expirados/revogados antigos (manual ou cron):
-- DELETE FROM refresh_tokens WHERE revoked = TRUE OR expires_at < NOW() - INTERVAL '30 days';


-- ─────────────────────────────────────────────────────────────
-- 2. Unicidade por usuário: (user_id, name)
--    Parcial (WHERE user_id IS NOT NULL) para preservar linhas
--    globais (user_id NULL / is_default) que podem repetir nomes.
--
--    ATENÇÃO — duplicatas pré-existentes quebram o CREATE INDEX.
--    2a. Detecte antes de migrar:
--      SELECT user_id, name, COUNT(*) FROM categories
--        WHERE user_id IS NOT NULL GROUP BY 1,2 HAVING COUNT(*) > 1;
--      SELECT user_id, name, COUNT(*) FROM payment_methods
--        WHERE user_id IS NOT NULL GROUP BY 1,2 HAVING COUNT(*) > 1;
--      SELECT user_id, name, COUNT(*) FROM income_categories
--        WHERE user_id IS NOT NULL GROUP BY 1,2 HAVING COUNT(*) > 1;
--    2b. Remova/fusione as duplicatas mantendo a mais antiga, ex.:
--      DELETE FROM categories a USING categories b
--        WHERE a.user_id IS NOT NULL
--          AND a.user_id = b.user_id AND a.name = b.name
--          AND a.ctid > b.ctid;
--    2c. Em inserts futuros use upsert idempotente, ex.:
--      INSERT INTO categories (user_id, name, color, icon)
--      VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING;
-- ─────────────────────────────────────────────────────────────

CREATE UNIQUE INDEX IF NOT EXISTS uq_categories_user_name
  ON categories (user_id, name)
  WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_methods_user_name
  ON payment_methods (user_id, name)
  WHERE user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_income_categories_user_name
  ON income_categories (user_id, name)
  WHERE user_id IS NOT NULL;


-- ─────────────────────────────────────────────────────────────
-- 3. CHECKs anti-saldo-negativo (idempotentes via DO block,
--    pois ADD CONSTRAINT não aceita IF NOT EXISTS no PG15)
-- ─────────────────────────────────────────────────────────────

DO $$
BEGIN
  ALTER TABLE savings_goals
    ADD CONSTRAINT chk_savings_current_nonneg CHECK (current_amount >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE physical_debtors
    ADD CONSTRAINT chk_phys_balance_nonneg CHECK (current_balance >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE legal_debtors
    ADD CONSTRAINT chk_legal_outstanding_nonneg CHECK (outstanding_balance >= 0);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- ─────────────────────────────────────────────────────────────
-- 4. FKs transactions → ON DELETE SET NULL
--    (apagar categoria/forma de pagamento preserva a transação)
--    Nomes auto-gerados no init.sql: transactions_category_id_fkey,
--    transactions_payment_method_id_fkey — mas o bloco abaixo
--    derruba QUALQUER FK dessas colunas, independente do nome.
-- ─────────────────────────────────────────────────────────────

DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid  = 'transactions'::regclass
      AND c.contype   = 'f'
      AND c.confrelid IN ('categories'::regclass, 'payment_methods'::regclass)
      AND a.attname   IN ('category_id', 'payment_method_id')
  LOOP
    EXECUTE format('ALTER TABLE transactions DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

DO $$
BEGIN
  ALTER TABLE transactions
    ADD CONSTRAINT transactions_category_id_fkey
    FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER TABLE transactions
    ADD CONSTRAINT transactions_payment_method_id_fkey
    FOREIGN KEY (payment_method_id) REFERENCES payment_methods(id) ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- ─────────────────────────────────────────────────────────────
-- 5. Trigger update_legal_balance() — análogo ao physical
--    Recalcula outstanding_balance = contracted_amount - SUM(payments);
--    marca 'paid' quando zerado (somente se status = 'active').
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION update_legal_balance()
RETURNS TRIGGER AS $$
DECLARE
  v_legal_debtor_id UUID;
BEGIN
  v_legal_debtor_id := COALESCE(NEW.legal_debtor_id, OLD.legal_debtor_id);

  UPDATE legal_debtors
  SET
    outstanding_balance = contracted_amount - COALESCE((
      SELECT SUM(amount_paid) FROM legal_debt_payments WHERE legal_debtor_id = v_legal_debtor_id
    ), 0),
    status = CASE
      WHEN contracted_amount - COALESCE((
        SELECT SUM(amount_paid) FROM legal_debt_payments WHERE legal_debtor_id = v_legal_debtor_id
      ), 0) <= 0
        AND status = 'active'
      THEN 'paid'
      ELSE status
    END,
    updated_at = NOW()
  WHERE id = v_legal_debtor_id;

  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_legal_balance ON legal_debt_payments;
CREATE TRIGGER trg_legal_balance
  AFTER INSERT OR UPDATE OR DELETE ON legal_debt_payments
  FOR EACH ROW EXECUTE FUNCTION update_legal_balance();


-- ─────────────────────────────────────────────────────────────
-- 6. Trigger genérico set_updated_at() para colunas updated_at
--    (savings_goals, physical_debtors, legal_debtors).
--    Coexiste com os triggers de recálculo de saldo, que também
--    setam updated_at = NOW() no UPDATE interno.
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_savings_goals_updated_at ON savings_goals;
CREATE TRIGGER trg_savings_goals_updated_at
  BEFORE UPDATE ON savings_goals
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_phys_debtors_updated_at ON physical_debtors;
CREATE TRIGGER trg_phys_debtors_updated_at
  BEFORE UPDATE ON physical_debtors
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

DROP TRIGGER IF EXISTS trg_legal_debtors_updated_at ON legal_debtors;
CREATE TRIGGER trg_legal_debtors_updated_at
  BEFORE UPDATE ON legal_debtors
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─────────────────────────────────────────────────────────────
-- FIM DO HARDENING
-- ─────────────────────────────────────────────────────────────
