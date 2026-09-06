-- ============================================================
-- DEDUP pré-hardening — fusão de (user_id, name) duplicados
-- Executar ANTES de db/03_hardening.sql em DBs criados antes
-- da wave 1 (os UNIQUEs parciais uq_*_user_name falham se
-- houver duplicatas). DBs fresh (compose monta 03_hardening
-- como 04_hardening.sql no initdb) NÃO precisam deste arquivo.
--
-- Idempotente: pode ser reexecutado com segurança. Re-execução
-- após dedup: SELECTs retornam 0 linhas, UPDATEs/DELETE afetam
-- 0 linhas, NOTICEs reportam 0.
--
-- Escopo: SOMENTE linhas com user_id IS NOT NULL. Globais
-- (user_id IS NULL / is_default) NÃO são tocadas.
--
-- Ordem por tabela (re-aponta FK ANTES de deletar, senão a FK
-- — ainda NO ACTION neste ponto — barra o DELETE):
--   categories      → re-aponta transactions.category_id
--   payment_methods → re-aponta transactions.payment_method_id
--   income_categories → re-aponta incomes.category_id
--
-- Sobrevivente (survivor) por grupo (user_id, name):
--   a linha de MIN(ctid) — a mais antiga fisicamente.
--
-- Uso:
--   psql $DATABASE_URL -v ON_ERROR_STOP=1 -f scripts/migrate/02_dedup.sql
--   (ou via scripts/migrate/migrate.sh, que orquestra tudo)
-- PostgreSQL 15
-- ============================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────
-- 0. DETECÇÃO (somente leitura) — rode também com --dry-run
--    Resultado esperado pós-dedup: 0 linhas em cada SELECT.
-- ─────────────────────────────────────────────────────────────

-- 0a. categories duplicadas por usuário
SELECT user_id, name, COUNT(*) AS n
FROM categories
WHERE user_id IS NOT NULL
GROUP BY 1, 2
HAVING COUNT(*) > 1
ORDER BY 1, 2;

-- 0b. payment_methods duplicados por usuário
SELECT user_id, name, COUNT(*) AS n
FROM payment_methods
WHERE user_id IS NOT NULL
GROUP BY 1, 2
HAVING COUNT(*) > 1
ORDER BY 1, 2;

-- 0c. income_categories duplicadas por usuário
SELECT user_id, name, COUNT(*) AS n
FROM income_categories
WHERE user_id IS NOT NULL
GROUP BY 1, 2
HAVING COUNT(*) > 1
ORDER BY 1, 2;

-- ─────────────────────────────────────────────────────────────
-- 1. FUSÃO — re-aponta FKs para o survivor e remove duplicatas
--    (bloco único; GET DIAGNOSTICS alimenta os RAISE NOTICE)
-- ─────────────────────────────────────────────────────────────

DO $$
DECLARE
  v_tx_cat_repoint   INT := 0;
  v_cat_deleted      INT := 0;
  v_tx_pm_repoint    INT := 0;
  v_pm_deleted       INT := 0;
  v_inc_cat_repoint  INT := 0;
  v_inc_cat_deleted  INT := 0;
BEGIN
  -- ── 1a. categories ──────────────────────────────────────────
  -- Re-aponta transactions.category_id das duplicatas → survivor
  WITH survivors AS (
    SELECT DISTINCT ON (user_id, name)
      id AS survivor_id, user_id, name
    FROM categories
    WHERE user_id IS NOT NULL
    ORDER BY user_id, name, ctid ASC
  ),
  dup_map AS (
    SELECT c.id AS dup_id, s.survivor_id
    FROM categories c
    JOIN survivors s
      ON s.user_id = c.user_id AND s.name = c.name
    WHERE c.user_id IS NOT NULL
      AND c.id <> s.survivor_id
  )
  UPDATE transactions t
  SET category_id = m.survivor_id
  FROM dup_map m
  WHERE t.category_id = m.dup_id;
  GET DIAGNOSTICS v_tx_cat_repoint = ROW_COUNT;

  -- Remove duplicatas mantendo MIN(ctid) por grupo
  DELETE FROM categories a USING categories b
  WHERE a.user_id IS NOT NULL
    AND a.user_id = b.user_id AND a.name = b.name
    AND a.ctid > b.ctid;
  GET DIAGNOSTICS v_cat_deleted = ROW_COUNT;

  RAISE NOTICE 'dedup categories: % transactions re-apontadas, % duplicatas removidas (survivor = MIN(ctid))',
    v_tx_cat_repoint, v_cat_deleted;

  -- ── 1b. payment_methods ─────────────────────────────────────
  -- Re-aponta transactions.payment_method_id das duplicatas → survivor
  WITH survivors AS (
    SELECT DISTINCT ON (user_id, name)
      id AS survivor_id, user_id, name
    FROM payment_methods
    WHERE user_id IS NOT NULL
    ORDER BY user_id, name, ctid ASC
  ),
  dup_map AS (
    SELECT c.id AS dup_id, s.survivor_id
    FROM payment_methods c
    JOIN survivors s
      ON s.user_id = c.user_id AND s.name = c.name
    WHERE c.user_id IS NOT NULL
      AND c.id <> s.survivor_id
  )
  UPDATE transactions t
  SET payment_method_id = m.survivor_id
  FROM dup_map m
  WHERE t.payment_method_id = m.dup_id;
  GET DIAGNOSTICS v_tx_pm_repoint = ROW_COUNT;

  -- Remove duplicatas mantendo MIN(ctid) por grupo
  DELETE FROM payment_methods a USING payment_methods b
  WHERE a.user_id IS NOT NULL
    AND a.user_id = b.user_id AND a.name = b.name
    AND a.ctid > b.ctid;
  GET DIAGNOSTICS v_pm_deleted = ROW_COUNT;

  RAISE NOTICE 'dedup payment_methods: % transactions re-apontadas, % duplicatas removidas (survivor = MIN(ctid))',
    v_tx_pm_repoint, v_pm_deleted;

  -- ── 1c. income_categories ───────────────────────────────────
  -- Re-aponta incomes.category_id das duplicatas → survivor
  WITH survivors AS (
    SELECT DISTINCT ON (user_id, name)
      id AS survivor_id, user_id, name
    FROM income_categories
    WHERE user_id IS NOT NULL
    ORDER BY user_id, name, ctid ASC
  ),
  dup_map AS (
    SELECT c.id AS dup_id, s.survivor_id
    FROM income_categories c
    JOIN survivors s
      ON s.user_id = c.user_id AND s.name = c.name
    WHERE c.user_id IS NOT NULL
      AND c.id <> s.survivor_id
  )
  UPDATE incomes i
  SET category_id = m.survivor_id
  FROM dup_map m
  WHERE i.category_id = m.dup_id;
  GET DIAGNOSTICS v_inc_cat_repoint = ROW_COUNT;

  -- Remove duplicatas mantendo MIN(ctid) por grupo
  DELETE FROM income_categories a USING income_categories b
  WHERE a.user_id IS NOT NULL
    AND a.user_id = b.user_id AND a.name = b.name
    AND a.ctid > b.ctid;
  GET DIAGNOSTICS v_inc_cat_deleted = ROW_COUNT;

  RAISE NOTICE 'dedup income_categories: % incomes re-apontados, % duplicatas removidas (survivor = MIN(ctid))',
    v_inc_cat_repoint, v_inc_cat_deleted;

  RAISE NOTICE 'dedup total: % FKs re-apontadas, % duplicatas removidas',
    (v_tx_cat_repoint + v_tx_pm_repoint + v_inc_cat_repoint),
    (v_cat_deleted + v_pm_deleted + v_inc_cat_deleted);
END $$;

-- ─────────────────────────────────────────────────────────────
-- 2. VERIFICAÇÃO pós-dedup (ainda dentro da transação) —
--    deve retornar 0 linhas; se retornar algo, dê ROLLBACK
--    manual (ou deixe o ON_ERROR_STOP abortar) e investigue.
-- ─────────────────────────────────────────────────────────────

SELECT user_id, name, COUNT(*) AS n
FROM categories
WHERE user_id IS NOT NULL
GROUP BY 1, 2
HAVING COUNT(*) > 1;

SELECT user_id, name, COUNT(*) AS n
FROM payment_methods
WHERE user_id IS NOT NULL
GROUP BY 1, 2
HAVING COUNT(*) > 1;

SELECT user_id, name, COUNT(*) AS n
FROM income_categories
WHERE user_id IS NOT NULL
GROUP BY 1, 2
HAVING COUNT(*) > 1;

COMMIT;

-- FIM DO DEDUP — próximo passo: psql $DATABASE_URL -f db/03_hardening.sql
