-- ============================================================
-- LUPA FINANÇAS — EXPANSÃO DE ESCOPO
-- Novas Features: Porquinho · Devedores Físicos · Devedores
-- Jurídicos · Receitas · Dashboard Financeiro Consolidado
-- Executar APÓS o init.sql existente (sem breaking changes)
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1.1  PORQUINHO — Metas e Reservas
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS savings_goals (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name              VARCHAR     NOT NULL,
  description       TEXT,
  icon              VARCHAR,
  color             VARCHAR(7),
  target_amount     NUMERIC(12,2) NOT NULL CHECK (target_amount > 0),
  current_amount    NUMERIC(12,2) NOT NULL DEFAULT 0,
  target_date       DATE,
  status            VARCHAR     NOT NULL DEFAULT 'active'
                    CHECK (status IN ('active', 'completed', 'cancelled')),
  auto_contribution BOOLEAN     NOT NULL DEFAULT FALSE,
  auto_amount       NUMERIC(12,2),
  auto_frequency    VARCHAR     CHECK (auto_frequency IN ('daily','weekly','monthly') OR auto_frequency IS NULL),
  auto_next_date    DATE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  -- Se aporte automático ativo, valores e frequência são obrigatórios
  CONSTRAINT chk_auto_fields CHECK (
    (auto_contribution = FALSE)
    OR (auto_contribution = TRUE AND auto_amount IS NOT NULL AND auto_frequency IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS savings_transactions (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  goal_id       UUID        NOT NULL REFERENCES savings_goals(id) ON DELETE CASCADE,
  user_id       UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type          VARCHAR     NOT NULL CHECK (type IN ('deposit', 'withdrawal')),
  amount        NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  note          TEXT,
  date          DATE        NOT NULL DEFAULT CURRENT_DATE,
  is_automatic  BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices
CREATE INDEX IF NOT EXISTS idx_savings_goals_user   ON savings_goals(user_id);
CREATE INDEX IF NOT EXISTS idx_savings_goals_status ON savings_goals(status);
CREATE INDEX IF NOT EXISTS idx_savings_tx_goal      ON savings_transactions(goal_id);
CREATE INDEX IF NOT EXISTS idx_savings_tx_user      ON savings_transactions(user_id);
CREATE INDEX IF NOT EXISTS idx_savings_tx_date      ON savings_transactions(date);

-- View: resumo de progresso de cada meta
CREATE OR REPLACE VIEW savings_summary AS
SELECT
  sg.id,
  sg.user_id,
  sg.name,
  sg.target_amount,
  sg.current_amount,
  sg.target_date,
  sg.status,
  sg.auto_contribution,
  sg.auto_amount,
  sg.auto_frequency,
  sg.auto_next_date,
  ROUND((sg.current_amount / NULLIF(sg.target_amount, 0)) * 100, 2)   AS progress_pct,
  (sg.target_amount - sg.current_amount)                               AS remaining_amount,

  -- Ritmo: média mensal dos últimos 3 meses de depósitos
  COALESCE((
    SELECT ROUND(AVG(monthly_total), 2)
    FROM (
      SELECT DATE_TRUNC('month', date) AS m, SUM(amount) AS monthly_total
      FROM   savings_transactions
      WHERE  goal_id = sg.id
        AND  type    = 'deposit'
        AND  date   >= CURRENT_DATE - INTERVAL '3 months'
      GROUP BY m
    ) sub
  ), 0) AS avg_monthly_contribution,

  -- Projeção: meses restantes no ritmo atual
  CASE
    WHEN COALESCE((
      SELECT AVG(monthly_total)
      FROM (
        SELECT DATE_TRUNC('month', date) AS m, SUM(amount) AS monthly_total
        FROM   savings_transactions
        WHERE  goal_id = sg.id
          AND  type    = 'deposit'
          AND  date   >= CURRENT_DATE - INTERVAL '3 months'
        GROUP BY m
      ) sub
    ), 0) > 0
    THEN CEIL(
      (sg.target_amount - sg.current_amount) /
      (SELECT AVG(monthly_total)
       FROM (
         SELECT DATE_TRUNC('month', date) AS m, SUM(amount) AS monthly_total
         FROM   savings_transactions
         WHERE  goal_id = sg.id
           AND  type    = 'deposit'
           AND  date   >= CURRENT_DATE - INTERVAL '3 months'
         GROUP BY m
       ) sub)
    )
    ELSE NULL
  END AS projected_months_to_goal
FROM savings_goals sg;

-- Trigger: recalcula current_amount e auto-completa a meta
CREATE OR REPLACE FUNCTION update_goal_balance()
RETURNS TRIGGER AS $$
DECLARE
  v_goal_id UUID;
BEGIN
  -- Suporte a DELETE (OLD) e INSERT/UPDATE (NEW)
  v_goal_id := COALESCE(NEW.goal_id, OLD.goal_id);

  UPDATE savings_goals
  SET
    current_amount = COALESCE((
      SELECT SUM(CASE WHEN type = 'deposit' THEN amount ELSE -amount END)
      FROM   savings_transactions
      WHERE  goal_id = v_goal_id
    ), 0),
    status = CASE
      WHEN COALESCE((
        SELECT SUM(CASE WHEN type = 'deposit' THEN amount ELSE -amount END)
        FROM   savings_transactions
        WHERE  goal_id = v_goal_id
      ), 0) >= target_amount
        AND status = 'active'
      THEN 'completed'
      ELSE status
    END,
    updated_at = NOW()
  WHERE id = v_goal_id;

  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_savings_balance ON savings_transactions;
CREATE TRIGGER trg_savings_balance
  AFTER INSERT OR UPDATE OR DELETE ON savings_transactions
  FOR EACH ROW EXECUTE FUNCTION update_goal_balance();


-- ─────────────────────────────────────────────────────────────
-- 1.2  DEVEDORES FÍSICOS — Dívidas com Pessoas
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS physical_debtors (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name             VARCHAR     NOT NULL,
  contact          VARCHAR,
  original_amount  NUMERIC(12,2) NOT NULL CHECK (original_amount > 0),
  current_balance  NUMERIC(12,2) NOT NULL,
  due_date         DATE,
  status           VARCHAR     NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active', 'paid', 'renegotiated')),
  notes            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS physical_debt_payments (
  id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  debtor_id    UUID        NOT NULL REFERENCES physical_debtors(id) ON DELETE CASCADE,
  user_id      UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount       NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  payment_date DATE        NOT NULL DEFAULT CURRENT_DATE,
  note         TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Índices
CREATE INDEX IF NOT EXISTS idx_phys_debtors_user   ON physical_debtors(user_id);
CREATE INDEX IF NOT EXISTS idx_phys_debtors_status ON physical_debtors(status);
CREATE INDEX IF NOT EXISTS idx_phys_payments_debtor ON physical_debt_payments(debtor_id);

-- Trigger: recalcula saldo devedor e marca como pago
CREATE OR REPLACE FUNCTION update_debtor_balance()
RETURNS TRIGGER AS $$
DECLARE
  v_debtor_id UUID;
BEGIN
  v_debtor_id := COALESCE(NEW.debtor_id, OLD.debtor_id);

  UPDATE physical_debtors
  SET
    current_balance = original_amount - COALESCE((
      SELECT SUM(amount) FROM physical_debt_payments WHERE debtor_id = v_debtor_id
    ), 0),
    status = CASE
      WHEN original_amount - COALESCE((
        SELECT SUM(amount) FROM physical_debt_payments WHERE debtor_id = v_debtor_id
      ), 0) <= 0
        AND status = 'active'
      THEN 'paid'
      ELSE status
    END,
    updated_at = NOW()
  WHERE id = v_debtor_id;

  RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_debtor_balance ON physical_debt_payments;
CREATE TRIGGER trg_debtor_balance
  AFTER INSERT OR UPDATE OR DELETE ON physical_debt_payments
  FOR EACH ROW EXECUTE FUNCTION update_debtor_balance();


-- ─────────────────────────────────────────────────────────────
-- 1.3  DEVEDORES JURÍDICOS — Empréstimos e Financiamentos
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS legal_debtors (
  id                   UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID          NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  institution_name     VARCHAR       NOT NULL,
  debt_type            VARCHAR       NOT NULL
                       CHECK (debt_type IN ('loan','financing','credit_card','overdraft','other')),
  contracted_amount    NUMERIC(12,2) NOT NULL CHECK (contracted_amount > 0),
  total_installments   INT           NOT NULL CHECK (total_installments > 0),
  current_installment  INT           NOT NULL DEFAULT 1,
  installment_amount   NUMERIC(12,2) NOT NULL CHECK (installment_amount > 0),
  outstanding_balance  NUMERIC(12,2) NOT NULL,
  due_day              INT           CHECK (due_day BETWEEN 1 AND 31),
  next_due_date        DATE,
  interest_rate        NUMERIC(6,4)  CHECK (interest_rate >= 0),
  status               VARCHAR       NOT NULL DEFAULT 'active'
                       CHECK (status IN ('active','paid','renegotiated','defaulted')),
  notes                TEXT,
  created_at           TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS legal_debt_payments (
  id                  UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_debtor_id     UUID          NOT NULL REFERENCES legal_debtors(id) ON DELETE CASCADE,
  user_id             UUID          NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  installment_number  INT           NOT NULL,
  amount_paid         NUMERIC(12,2) NOT NULL CHECK (amount_paid > 0),
  payment_date        DATE          NOT NULL DEFAULT CURRENT_DATE,
  note                TEXT,
  created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Índices
CREATE INDEX IF NOT EXISTS idx_legal_debtors_user   ON legal_debtors(user_id);
CREATE INDEX IF NOT EXISTS idx_legal_debtors_status ON legal_debtors(status);
CREATE INDEX IF NOT EXISTS idx_legal_debtors_due    ON legal_debtors(next_due_date);
CREATE INDEX IF NOT EXISTS idx_legal_payments_debtor ON legal_debt_payments(legal_debtor_id);

-- View: progresso de pagamento por dívida jurídica
CREATE OR REPLACE VIEW legal_debt_evolution AS
SELECT
  ld.id,
  ld.user_id,
  ld.institution_name,
  ld.debt_type,
  ld.contracted_amount,
  ld.total_installments,
  ld.current_installment,
  ld.installment_amount,
  ld.outstanding_balance,
  ld.next_due_date,
  ld.interest_rate,
  ld.status,
  ROUND(
    ((ld.current_installment - 1)::NUMERIC / NULLIF(ld.total_installments, 0)) * 100,
    2
  )                                                                           AS paid_pct,
  COALESCE((
    SELECT SUM(amount_paid) FROM legal_debt_payments WHERE legal_debtor_id = ld.id
  ), 0)                                                                       AS total_paid,
  -- Parcelas restantes
  (ld.total_installments - (ld.current_installment - 1))                     AS remaining_installments,
  -- Custo total restante (sem considerar juros futuros — saldo já inclui)
  ld.outstanding_balance                                                      AS remaining_amount
FROM legal_debtors ld;


-- ─────────────────────────────────────────────────────────────
-- 1.4  RECEITAS — Salários, Freelances e Ganhos
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS income_categories (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID        REFERENCES users(id) ON DELETE CASCADE, -- NULL = padrão do sistema
  name       VARCHAR     NOT NULL,
  color      VARCHAR(7),
  icon       VARCHAR,
  is_default BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS incomes (
  id                   UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID          NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category_id          UUID          REFERENCES income_categories(id),
  type                 VARCHAR       NOT NULL
                       CHECK (type IN ('salary','freelance','rental','investment','bonus','other')),
  description          VARCHAR       NOT NULL,
  source               VARCHAR,
  amount               NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  received_date        DATE          NOT NULL,
  is_recurring         BOOLEAN       NOT NULL DEFAULT FALSE,
  recurrence_frequency VARCHAR
                       CHECK (recurrence_frequency IN ('weekly','monthly','yearly') OR recurrence_frequency IS NULL),
  recurrence_group_id  UUID,
  expected_date        DATE,
  is_received          BOOLEAN       NOT NULL DEFAULT TRUE,
  notes                TEXT,
  created_at           TIMESTAMPTZ   NOT NULL DEFAULT NOW()
);

-- Índices
CREATE INDEX IF NOT EXISTS idx_incomes_user       ON incomes(user_id);
CREATE INDEX IF NOT EXISTS idx_incomes_date       ON incomes(received_date);
CREATE INDEX IF NOT EXISTS idx_incomes_type       ON incomes(type);
CREATE INDEX IF NOT EXISTS idx_incomes_recurring  ON incomes(recurrence_group_id);
CREATE INDEX IF NOT EXISTS idx_income_cat_user    ON income_categories(user_id);

-- Seeds: categorias de receita padrão (idempotente)
INSERT INTO income_categories (user_id, name, color, icon, is_default)
SELECT NULL, 'Salário',        '#3B82F6', 'briefcase',  TRUE WHERE NOT EXISTS (
  SELECT 1 FROM income_categories WHERE name = 'Salário' AND user_id IS NULL
);
INSERT INTO income_categories (user_id, name, color, icon, is_default)
SELECT NULL, 'Freelance',      '#F5D800', 'code',        TRUE WHERE NOT EXISTS (
  SELECT 1 FROM income_categories WHERE name = 'Freelance' AND user_id IS NULL
);
INSERT INTO income_categories (user_id, name, color, icon, is_default)
SELECT NULL, 'Aluguel',        '#10B981', 'home',        TRUE WHERE NOT EXISTS (
  SELECT 1 FROM income_categories WHERE name = 'Aluguel' AND user_id IS NULL
);
INSERT INTO income_categories (user_id, name, color, icon, is_default)
SELECT NULL, 'Investimentos',  '#8B5CF6', 'trending-up', TRUE WHERE NOT EXISTS (
  SELECT 1 FROM income_categories WHERE name = 'Investimentos' AND user_id IS NULL
);
INSERT INTO income_categories (user_id, name, color, icon, is_default)
SELECT NULL, 'Bônus',          '#FF3B3B', 'gift',        TRUE WHERE NOT EXISTS (
  SELECT 1 FROM income_categories WHERE name = 'Bônus' AND user_id IS NULL
);
INSERT INTO income_categories (user_id, name, color, icon, is_default)
SELECT NULL, 'Outros',         '#777777', 'plus-circle', TRUE WHERE NOT EXISTS (
  SELECT 1 FROM income_categories WHERE name = 'Outros' AND user_id IS NULL
);


-- ─────────────────────────────────────────────────────────────
-- 1.5  VIEW CONSOLIDADA — Dashboard Financeiro 360°
-- ─────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW financial_overview AS
SELECT
  u.id AS user_id,

  -- ── Receitas recebidas no mês corrente ──────────────────
  COALESCE((
    SELECT SUM(amount) FROM incomes
    WHERE  user_id    = u.id
      AND  is_received = TRUE
      AND  DATE_TRUNC('month', received_date) = DATE_TRUNC('month', CURRENT_DATE)
  ), 0) AS monthly_income,

  -- ── Gastos no mês corrente (tabela transactions) ─────────
  COALESCE((
    SELECT SUM(amount) FROM transactions
    WHERE  user_id = u.id
      AND  DATE_TRUNC('month', date) = DATE_TRUNC('month', CURRENT_DATE)
  ), 0) AS monthly_expenses,

  -- ── Saldo disponível (receitas - gastos no mês) ──────────
  COALESCE((
    SELECT SUM(amount) FROM incomes
    WHERE  user_id    = u.id
      AND  is_received = TRUE
      AND  DATE_TRUNC('month', received_date) = DATE_TRUNC('month', CURRENT_DATE)
  ), 0)
  -
  COALESCE((
    SELECT SUM(amount) FROM transactions
    WHERE  user_id = u.id
      AND  DATE_TRUNC('month', date) = DATE_TRUNC('month', CURRENT_DATE)
  ), 0) AS available_balance,

  -- ── Total guardado em porquinhos ativos ──────────────────
  COALESCE((
    SELECT SUM(current_amount) FROM savings_goals
    WHERE  user_id = u.id AND status = 'active'
  ), 0) AS total_saved_in_goals,

  -- ── Dívidas ativas com pessoas físicas ───────────────────
  COALESCE((
    SELECT SUM(current_balance) FROM physical_debtors
    WHERE  user_id = u.id AND status = 'active'
  ), 0) AS total_physical_debt,

  -- ── Dívidas ativas com instituições jurídicas ────────────
  COALESCE((
    SELECT SUM(outstanding_balance) FROM legal_debtors
    WHERE  user_id = u.id AND status = 'active'
  ), 0) AS total_legal_debt,

  -- ── Total de dívidas (físico + jurídico) ─────────────────
  COALESCE((
    SELECT SUM(current_balance) FROM physical_debtors
    WHERE  user_id = u.id AND status = 'active'
  ), 0)
  +
  COALESCE((
    SELECT SUM(outstanding_balance) FROM legal_debtors
    WHERE  user_id = u.id AND status = 'active'
  ), 0) AS total_debt,

  -- ── Receitas previstas (ainda não recebidas) no mês ──────
  COALESCE((
    SELECT SUM(amount) FROM incomes
    WHERE  user_id    = u.id
      AND  is_received = FALSE
      AND  DATE_TRUNC('month', expected_date) = DATE_TRUNC('month', CURRENT_DATE)
  ), 0) AS monthly_expected_income,

  -- ── Patrimônio líquido ────────────────────────────────────
  -- (saldo_disponível + porquinhos) - (dívidas físicas + jurídicas)
  (
    COALESCE((
      SELECT SUM(amount) FROM incomes
      WHERE  user_id    = u.id
        AND  is_received = TRUE
        AND  DATE_TRUNC('month', received_date) = DATE_TRUNC('month', CURRENT_DATE)
    ), 0)
    -
    COALESCE((
      SELECT SUM(amount) FROM transactions
      WHERE  user_id = u.id
        AND  DATE_TRUNC('month', date) = DATE_TRUNC('month', CURRENT_DATE)
    ), 0)
    +
    COALESCE((
      SELECT SUM(current_amount) FROM savings_goals
      WHERE  user_id = u.id AND status = 'active'
    ), 0)
    -
    COALESCE((
      SELECT SUM(current_balance) FROM physical_debtors
      WHERE  user_id = u.id AND status = 'active'
    ), 0)
    -
    COALESCE((
      SELECT SUM(outstanding_balance) FROM legal_debtors
      WHERE  user_id = u.id AND status = 'active'
    ), 0)
  ) AS net_worth

FROM users u;

-- ─────────────────────────────────────────────────────────────
-- FIM DA EXPANSÃO
-- ─────────────────────────────────────────────────────────────