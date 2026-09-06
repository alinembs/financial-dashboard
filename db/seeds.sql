-- ============================================================
-- SEEDS — Dados Iniciais (SEGUROS PARA PRODUÇÃO)
-- Painel Financeiro Pessoal
-- ============================================================
-- ATENÇÃO: Este script depende do init.sql já ter sido executado.
-- Inserção de categorias e formas de pagamento padrão do sistema
-- (is_default = TRUE, user_id = NULL → globais para todos os usuários).
-- Este arquivo NÃO contém dados demo e pode rodar em produção.
-- Dados demo (demo@financeiro.local + transações) vivem em
-- db/seeds.dev.sql (DEV ONLY) — NUNCA monte esse arquivo em prod.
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
-- DADOS DEMO MOVIDOS PARA db/seeds.dev.sql (DEV ONLY).
-- Não inserir demo@financeiro.local nem transações de exemplo aqui:
-- este arquivo roda em produção via 02_seeds.sql.
-- Para dev local, monte seeds.dev.sql como 04_seeds_dev.sql
-- (ver comentário DEV ONLY no docker-compose.yml).
-- ────────────────────────────────────────────────────────────
