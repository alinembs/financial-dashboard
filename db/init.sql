-- ============================================================
-- PAINEL FINANCEIRO PESSOAL — DDL COMPLETO
-- PostgreSQL 15
-- ============================================================

-- Habilita extensão para geração de UUID
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ────────────────────────────────────────────────────────────
-- TABELAS
-- ────────────────────────────────────────────────────────────

-- users
CREATE TABLE IF NOT EXISTS users (
    id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    email         VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    created_at    TIMESTAMPTZ  DEFAULT NOW()
);

COMMENT ON TABLE  users              IS 'Usuários do sistema financeiro';
COMMENT ON COLUMN users.password_hash IS 'Hash bcrypt da senha — nunca armazenar plaintext';

-- categories
CREATE TABLE IF NOT EXISTS categories (
    id         UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID         REFERENCES users(id) ON DELETE CASCADE,
    name       VARCHAR(100) NOT NULL,
    color      VARCHAR(7),                   -- hex: #RRGGBB
    icon       VARCHAR(50),                  -- nome do ícone (ex: "home", "car")
    is_default BOOLEAN      DEFAULT FALSE,
    created_at TIMESTAMPTZ  DEFAULT NOW()
);

COMMENT ON TABLE  categories            IS 'Categorias de transações (globais is_default=true ou por usuário)';
COMMENT ON COLUMN categories.color      IS 'Cor hexadecimal para exibição na UI (#RRGGBB)';
COMMENT ON COLUMN categories.icon       IS 'Nome do ícone da biblioteca de ícones do frontend';
COMMENT ON COLUMN categories.is_default IS 'TRUE = categoria global do sistema, não pertence a um usuário específico';

-- payment_methods
CREATE TABLE IF NOT EXISTS payment_methods (
    id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID        REFERENCES users(id) ON DELETE CASCADE,
    name       VARCHAR(100) NOT NULL,
    type       VARCHAR(20)  CHECK (type IN ('credit_card', 'debit', 'pix', 'cash', 'other')),
    color      VARCHAR(7),
    is_default BOOLEAN     DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

COMMENT ON TABLE  payment_methods IS 'Formas de pagamento disponíveis por usuário';
COMMENT ON COLUMN payment_methods.type IS 'Enum: credit_card | debit | pix | cash | other';

-- transactions
CREATE TABLE IF NOT EXISTS transactions (
    id                   UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id              UUID           NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type                 VARCHAR(20)    NOT NULL CHECK (type IN ('single', 'subscription', 'installment')),
    description          VARCHAR(255)   NOT NULL,
    amount               NUMERIC(12, 2) NOT NULL,
    date                 DATE           NOT NULL,
    due_date             DATE,
    category_id          UUID           REFERENCES categories(id),
    payment_method_id    UUID           REFERENCES payment_methods(id),
    installment_group_id UUID,           -- UUID compartilhado entre parcelas do mesmo parcelamento
    installment_number   INT,            -- número desta parcela (ex: 1)
    installment_total    INT,            -- total de parcelas (ex: 12)
    is_paid              BOOLEAN        DEFAULT FALSE,
    created_at           TIMESTAMPTZ    DEFAULT NOW(),

    -- Garante consistência: se tem número de parcela, precisa ter total e grupo
    CONSTRAINT chk_installment_consistency CHECK (
        (installment_group_id IS NULL AND installment_number IS NULL AND installment_total IS NULL)
        OR
        (installment_group_id IS NOT NULL AND installment_number IS NOT NULL AND installment_total IS NOT NULL)
    ),
    -- Parcela não pode ser maior que o total
    CONSTRAINT chk_installment_range CHECK (
        installment_number IS NULL OR (installment_number >= 1 AND installment_number <= installment_total)
    ),
    -- amount deve ser positivo
    CONSTRAINT chk_amount_positive CHECK (amount > 0)
);

COMMENT ON TABLE  transactions                   IS 'Transações financeiras: únicas, assinaturas ou parcelamentos';
COMMENT ON COLUMN transactions.type              IS 'single=única | subscription=recorrente | installment=parcelada';
COMMENT ON COLUMN transactions.installment_group_id IS 'UUID compartilhado entre todas as parcelas do mesmo parcelamento';


-- ────────────────────────────────────────────────────────────
-- ÍNDICES
-- ────────────────────────────────────────────────────────────

-- Consultas por usuário são as mais frequentes
CREATE INDEX IF NOT EXISTS idx_transactions_user_id
    ON transactions (user_id);

-- Filtros e ordenação por data
CREATE INDEX IF NOT EXISTS idx_transactions_date
    ON transactions (date DESC);

-- Agrupamento de parcelas
CREATE INDEX IF NOT EXISTS idx_transactions_installment_group
    ON transactions (installment_group_id)
    WHERE installment_group_id IS NOT NULL;

-- Filtros por tipo de transação
CREATE INDEX IF NOT EXISTS idx_transactions_type
    ON transactions (type);

-- Índice composto para dashboard: usuário + período (caso de uso mais comum)
CREATE INDEX IF NOT EXISTS idx_transactions_user_date
    ON transactions (user_id, date DESC);

-- Índice para busca de categorias por usuário
CREATE INDEX IF NOT EXISTS idx_categories_user_id
    ON categories (user_id)
    WHERE user_id IS NOT NULL;

-- Índice para pagamentos por usuário
CREATE INDEX IF NOT EXISTS idx_payment_methods_user_id
    ON payment_methods (user_id)
    WHERE user_id IS NOT NULL;


-- ────────────────────────────────────────────────────────────
-- VIEW: monthly_summary
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW monthly_summary AS
SELECT
    t.user_id,
    DATE_TRUNC('month', t.date)::DATE                  AS month,
    TO_CHAR(t.date, 'YYYY-MM')                         AS month_label,
    c.id                                               AS category_id,
    c.name                                             AS category_name,
    c.color                                            AS category_color,
    c.icon                                             AS category_icon,
    pm.id                                              AS payment_method_id,
    pm.name                                            AS payment_method_name,
    pm.type                                            AS payment_method_type,
    COUNT(*)                                           AS transaction_count,
    SUM(t.amount)                                      AS total_amount,
    SUM(CASE WHEN t.is_paid THEN t.amount ELSE 0 END)  AS paid_amount,
    SUM(CASE WHEN NOT t.is_paid THEN t.amount ELSE 0 END) AS pending_amount,
    AVG(t.amount)                                      AS avg_amount
FROM
    transactions t
    LEFT JOIN categories    c  ON t.category_id       = c.id
    LEFT JOIN payment_methods pm ON t.payment_method_id = pm.id
GROUP BY
    t.user_id,
    DATE_TRUNC('month', t.date),
    TO_CHAR(t.date, 'YYYY-MM'),
    c.id, c.name, c.color, c.icon,
    pm.id, pm.name, pm.type;

COMMENT ON VIEW monthly_summary IS
    'Resumo mensal de gastos agrupado por usuário, mês, categoria e forma de pagamento';


-- ────────────────────────────────────────────────────────────
-- VIEW: user_balance_summary (bônus — resumo geral por usuário)
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE VIEW user_balance_summary AS
SELECT
    user_id,
    COUNT(*)                                              AS total_transactions,
    SUM(amount)                                           AS total_amount,
    SUM(CASE WHEN is_paid THEN amount ELSE 0 END)         AS total_paid,
    SUM(CASE WHEN NOT is_paid THEN amount ELSE 0 END)     AS total_pending,
    COUNT(CASE WHEN type = 'subscription' THEN 1 END)     AS subscription_count,
    SUM(CASE WHEN type = 'subscription' THEN amount END)  AS subscription_total,
    COUNT(CASE WHEN type = 'installment' THEN 1 END)      AS installment_count,
    MIN(date)                                             AS first_transaction_date,
    MAX(date)                                             AS last_transaction_date
FROM transactions
GROUP BY user_id;

COMMENT ON VIEW user_balance_summary IS 'Resumo financeiro geral por usuário';


-- ────────────────────────────────────────────────────────────
-- FUNÇÃO PL/pgSQL: create_installments
-- ────────────────────────────────────────────────────────────
-- Cria N parcelas de um parcelamento, com datas mensais
-- subsequentes e installment_group_id compartilhado.
--
-- Parâmetros:
--   p_user_id           UUID   — ID do usuário
--   p_description       TEXT   — descrição base (ex: "Notebook")
--   p_total_amount      NUMERIC — valor total do parcelamento
--   p_installments_count INT   — número de parcelas
--   p_start_date        DATE   — data da primeira parcela
--   p_category_id       UUID   — categoria (pode ser NULL)
--   p_payment_method_id UUID   — forma de pagamento (pode ser NULL)
--
-- Retorna: UUID do installment_group_id gerado
-- ────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION create_installments(
    p_user_id            UUID,
    p_description        TEXT,
    p_total_amount       NUMERIC(12, 2),
    p_installments_count INT,
    p_start_date         DATE,
    p_category_id        UUID    DEFAULT NULL,
    p_payment_method_id  UUID    DEFAULT NULL
)
RETURNS UUID
LANGUAGE plpgsql
AS $$
DECLARE
    v_group_id       UUID;
    v_installment_amount NUMERIC(12, 2);
    v_last_amount    NUMERIC(12, 2);
    v_installment_label TEXT;
    i                INT;
BEGIN
    -- Validações básicas
    IF p_installments_count < 1 THEN
        RAISE EXCEPTION 'O número de parcelas deve ser >= 1. Recebido: %', p_installments_count;
    END IF;

    IF p_total_amount <= 0 THEN
        RAISE EXCEPTION 'O valor total deve ser positivo. Recebido: %', p_total_amount;
    END IF;

    -- Verifica se o usuário existe
    IF NOT EXISTS (SELECT 1 FROM users WHERE id = p_user_id) THEN
        RAISE EXCEPTION 'Usuário com id % não encontrado', p_user_id;
    END IF;

    -- Gera um UUID único para o grupo de parcelamento
    v_group_id := gen_random_uuid();

    -- Calcula o valor de cada parcela (arredondado para baixo)
    v_installment_amount := TRUNC(p_total_amount / p_installments_count, 2);

    -- A última parcela absorve a diferença de centavos (evita perda por arredondamento)
    v_last_amount := p_total_amount - (v_installment_amount * (p_installments_count - 1));

    -- Insere cada parcela
    FOR i IN 1..p_installments_count LOOP
        -- Label: "Notebook (1/12)", "Notebook (2/12)", etc.
        v_installment_label := p_description || ' (' || i || '/' || p_installments_count || ')';

        INSERT INTO transactions (
            user_id,
            type,
            description,
            amount,
            date,
            due_date,
            category_id,
            payment_method_id,
            installment_group_id,
            installment_number,
            installment_total,
            is_paid
        ) VALUES (
            p_user_id,
            'installment',
            v_installment_label,
            CASE WHEN i = p_installments_count THEN v_last_amount ELSE v_installment_amount END,
            p_start_date + ((i - 1) * INTERVAL '1 month'),
            p_start_date + ((i - 1) * INTERVAL '1 month') + INTERVAL '5 days', -- vencimento 5 dias após
            p_category_id,
            p_payment_method_id,
            v_group_id,
            i,
            p_installments_count,
            FALSE
        );
    END LOOP;

    RETURN v_group_id;
END;
$$;

COMMENT ON FUNCTION create_installments IS
    'Cria N parcelas mensais de um parcelamento. Retorna o installment_group_id compartilhado entre as parcelas.
     Uso: SELECT create_installments(user_id, ''Notebook'', 3600.00, 12, ''2024-01-15'', category_id, payment_method_id)';


-- ────────────────────────────────────────────────────────────
-- FUNÇÃO AUXILIAR: get_monthly_totals (bônus)
-- ────────────────────────────────────────────────────────────
-- Retorna o total de gastos por mês para um usuário
-- em um intervalo de datas.

CREATE OR REPLACE FUNCTION get_monthly_totals(
    p_user_id   UUID,
    p_from_date DATE DEFAULT DATE_TRUNC('year', CURRENT_DATE)::DATE,
    p_to_date   DATE DEFAULT CURRENT_DATE
)
RETURNS TABLE (
    month_label    TEXT,
    month_start    DATE,
    total_amount   NUMERIC,
    paid_amount    NUMERIC,
    pending_amount NUMERIC,
    count          BIGINT
)
LANGUAGE SQL
STABLE
AS $$
    SELECT
        TO_CHAR(DATE_TRUNC('month', date), 'Mon/YY') AS month_label,
        DATE_TRUNC('month', date)::DATE              AS month_start,
        SUM(amount)                                  AS total_amount,
        SUM(CASE WHEN is_paid THEN amount ELSE 0 END) AS paid_amount,
        SUM(CASE WHEN NOT is_paid THEN amount ELSE 0 END) AS pending_amount,
        COUNT(*)                                     AS count
    FROM transactions
    WHERE user_id = p_user_id
      AND date BETWEEN p_from_date AND p_to_date
    GROUP BY DATE_TRUNC('month', date)
    ORDER BY month_start;
$$;

COMMENT ON FUNCTION get_monthly_totals IS
    'Retorna totais mensais de um usuário em um intervalo. Padrão: ano corrente até hoje.';
