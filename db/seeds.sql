-- ============================================================
-- SEEDS — Dados Iniciais
-- Painel Financeiro Pessoal
-- ============================================================
-- ATENÇÃO: Este script depende do init.sql já ter sido executado.
-- Inserção de categorias e formas de pagamento padrão do sistema
-- (is_default = TRUE, user_id = NULL → globais para todos os usuários).
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- CATEGORIAS PADRÃO DO SISTEMA
-- (user_id = NULL = disponíveis para todos os usuários)
-- ────────────────────────────────────────────────────────────

INSERT INTO categories (name, color, icon, is_default, user_id) VALUES
    ('Moradia',      '#4A90D9', 'home',          TRUE, NULL),
    ('Transporte',   '#F5A623', 'car',            TRUE, NULL),
    ('Alimentação',  '#7ED321', 'utensils',       TRUE, NULL),
    ('Lazer',        '#BD10E0', 'smile',          TRUE, NULL),
    ('Saúde',        '#D0021B', 'heart-pulse',    TRUE, NULL),
    ('Educação',     '#4A4A4A', 'graduation-cap', TRUE, NULL),
    ('Outros',       '#9B9B9B', 'package',        TRUE, NULL)
ON CONFLICT DO NOTHING;


-- ────────────────────────────────────────────────────────────
-- FORMAS DE PAGAMENTO PADRÃO DO SISTEMA
-- (user_id = NULL = disponíveis para todos os usuários)
-- ────────────────────────────────────────────────────────────

INSERT INTO payment_methods (name, type, color, is_default, user_id) VALUES
    ('Cartão de Crédito A', 'credit_card', '#6B4FBB', TRUE, NULL),
    ('Cartão de Crédito B', 'credit_card', '#C0392B', TRUE, NULL),
    ('Débito',              'debit',       '#27AE60', TRUE, NULL),
    ('PIX',                 'pix',         '#00B3A4', TRUE, NULL)
ON CONFLICT DO NOTHING;


-- ────────────────────────────────────────────────────────────
-- USUÁRIO DE DEMONSTRAÇÃO (para testes locais)
-- Senha: "demo1234" — hash bcrypt
-- ────────────────────────────────────────────────────────────

INSERT INTO users (id, email, password_hash)
VALUES (
    '00000000-0000-0000-0000-000000000001',
    'demo@financeiro.local',
    -- bcrypt hash de "demo1234" com cost=12
    '$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxMQJqhN8/Iewi/HC5GbnEhGPMe'
)
ON CONFLICT (email) DO NOTHING;


-- ────────────────────────────────────────────────────────────
-- TRANSAÇÕES DE EXEMPLO para o usuário demo
-- ────────────────────────────────────────────────────────────

DO $$
DECLARE
    v_demo_user_id       UUID := '00000000-0000-0000-0000-000000000001';
    v_cat_moradia        UUID;
    v_cat_transporte     UUID;
    v_cat_alimentacao    UUID;
    v_cat_lazer          UUID;
    v_cat_saude          UUID;
    v_cat_educacao       UUID;
    v_pm_credito_a       UUID;
    v_pm_credito_b       UUID;
    v_pm_debito          UUID;
    v_pm_pix             UUID;
BEGIN
    -- Busca IDs das categorias padrão
    SELECT id INTO v_cat_moradia     FROM categories WHERE name = 'Moradia'     AND is_default = TRUE;
    SELECT id INTO v_cat_transporte  FROM categories WHERE name = 'Transporte'  AND is_default = TRUE;
    SELECT id INTO v_cat_alimentacao FROM categories WHERE name = 'Alimentação' AND is_default = TRUE;
    SELECT id INTO v_cat_lazer       FROM categories WHERE name = 'Lazer'       AND is_default = TRUE;
    SELECT id INTO v_cat_saude       FROM categories WHERE name = 'Saúde'       AND is_default = TRUE;
    SELECT id INTO v_cat_educacao    FROM categories WHERE name = 'Educação'    AND is_default = TRUE;

    -- Busca IDs das formas de pagamento padrão
    SELECT id INTO v_pm_credito_a FROM payment_methods WHERE name = 'Cartão de Crédito A' AND is_default = TRUE;
    SELECT id INTO v_pm_credito_b FROM payment_methods WHERE name = 'Cartão de Crédito B' AND is_default = TRUE;
    SELECT id INTO v_pm_debito    FROM payment_methods WHERE name = 'Débito'              AND is_default = TRUE;
    SELECT id INTO v_pm_pix       FROM payment_methods WHERE name = 'PIX'                AND is_default = TRUE;

    -- ── Transações únicas (mês corrente) ──
    INSERT INTO transactions (user_id, type, description, amount, date, due_date, category_id, payment_method_id, is_paid)
    VALUES
        (v_demo_user_id, 'single', 'Aluguel',             1800.00, DATE_TRUNC('month', CURRENT_DATE),       DATE_TRUNC('month', CURRENT_DATE) + 5,  v_cat_moradia,     v_pm_pix,       TRUE),
        (v_demo_user_id, 'single', 'Supermercado',         320.50, CURRENT_DATE - 3,                        CURRENT_DATE - 3,                       v_cat_alimentacao, v_pm_debito,    TRUE),
        (v_demo_user_id, 'single', 'Farmácia',              89.90, CURRENT_DATE - 1,                        CURRENT_DATE - 1,                       v_cat_saude,       v_pm_debito,    TRUE),
        (v_demo_user_id, 'single', 'Combustível',          180.00, CURRENT_DATE - 7,                        CURRENT_DATE - 7,                       v_cat_transporte,  v_pm_credito_a, FALSE),
        (v_demo_user_id, 'single', 'Cinema',                60.00, CURRENT_DATE - 10,                       CURRENT_DATE - 10,                      v_cat_lazer,       v_pm_credito_b, FALSE);

    -- ── Assinaturas recorrentes ──
    INSERT INTO transactions (user_id, type, description, amount, date, due_date, category_id, payment_method_id, is_paid)
    VALUES
        (v_demo_user_id, 'subscription', 'Netflix',          39.90,  DATE_TRUNC('month', CURRENT_DATE) + 10, DATE_TRUNC('month', CURRENT_DATE) + 10, v_cat_lazer,    v_pm_credito_b, TRUE),
        (v_demo_user_id, 'subscription', 'Spotify',          21.90,  DATE_TRUNC('month', CURRENT_DATE) + 15, DATE_TRUNC('month', CURRENT_DATE) + 15, v_cat_lazer,    v_pm_credito_b, TRUE),
        (v_demo_user_id, 'subscription', 'Plano de Saúde',  350.00,  DATE_TRUNC('month', CURRENT_DATE) + 5,  DATE_TRUNC('month', CURRENT_DATE) + 5,  v_cat_saude,    v_pm_debito,    TRUE),
        (v_demo_user_id, 'subscription', 'Curso Online',    149.90,  DATE_TRUNC('month', CURRENT_DATE) + 20, DATE_TRUNC('month', CURRENT_DATE) + 20, v_cat_educacao, v_pm_credito_a, FALSE);

    -- ── Parcelamentos via função ──
    -- Notebook: R$ 4.800,00 em 12x
    PERFORM create_installments(
        v_demo_user_id,
        'Notebook',
        4800.00,
        12,
        (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '2 months')::DATE,
        v_cat_educacao,
        v_pm_credito_a
    );

    -- Geladeira: R$ 2.100,00 em 6x
    PERFORM create_installments(
        v_demo_user_id,
        'Geladeira',
        2100.00,
        6,
        (DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '1 month')::DATE,
        v_cat_moradia,
        v_pm_credito_b
    );

    RAISE NOTICE 'Seeds de transações demo inseridos com sucesso para o usuário %', v_demo_user_id;
END;
$$;
