#!/usr/bin/env bash
# ============================================================
# migrate.sh — aplica o hardening (wave 1) em DBs EXISTENTES
#
# DBs fresh (docker compose up do zero) NÃO precisam deste
# script: o compose já monta db/03_hardening.sql como
# 04_hardening.sql no initdb. Use este script somente quando o
# banco foi criado ANTES da wave 1 (sem refresh_tokens, sem
# uq_*, sem triggers legal/updated_at).
#
# Passos:
#   1) pg_isready (banco acessível?)
#   2) scripts/migrate/02_dedup.sql (fusão de duplicatas)
#   3) db/03_hardening.sql (idempotente)
#   4) verificações: refresh_tokens, uq_*, triggers
#   5) smoke INSERT em refresh_tokens + ROLLBACK (não persiste)
#
# Uso (da raiz do repo):
#   ./scripts/migrate/migrate.sh --dry-run   # só SELECTs de detecção, não altera nada
#   ./scripts/migrate/migrate.sh              # migração real (pede confirmação)
#   ./scripts/migrate/migrate.sh --yes        # migração real sem confirmação (CI)
#
# Conexão: usa $DATABASE_URL se definido; senão monta a partir
# de .env (POSTGRES_USER/PASSWORD/DB + PGHOST/PGPORT, default
# localhost:5432). A senha NUNCA é impressa nos logs.
# ============================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
DEDUP_SQL="$SCRIPT_DIR/02_dedup.sql"
HARDENING_SQL="$REPO_ROOT/db/03_hardening.sql"
ENV_FILE="$REPO_ROOT/.env"

DRY_RUN=0
ASSUME_YES=0

log()  { echo "▶ $1"; }
ok()   { echo "✅ PASS: $1"; }
warn() { echo "⚠️  WARN: $1"; }
fail() { echo "❌ FAIL: $1" >&2; exit 1; }

usage() {
  sed -n '2,/^# ===/p' "$0" | sed 's/^# \{0,1\}//'
  echo "Flags: --dry-run (só detecção) | --yes (sem confirmação) | -h|--help"
}

# ── flags ─────────────────────────────────────────────────────
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY_RUN=1 ;;
    --yes) ASSUME_YES=1 ;;
    -h|--help) usage; exit 0 ;;
    *) fail "flag desconhecida: $arg (use -h para ajuda)" ;;
  esac
done

[ -f "$DEDUP_SQL" ] || fail "arquivo $DEDUP_SQL não encontrado"
[ -f "$HARDENING_SQL" ] || fail "arquivo $HARDENING_SQL não encontrado"
command -v psql >/dev/null || fail "psql não encontrado no PATH (instale postgresql-client)"

# ── conexão: .env e/ou DATABASE_URL ───────────────────────────
if [ -f "$ENV_FILE" ]; then
  # shellcheck disable=SC1090
  set -a; . "$ENV_FILE"; set +a
  log "variáveis carregadas de .env"
fi

if [ -z "${DATABASE_URL:-}" ]; then
  : "${POSTGRES_USER:?POSTGRES_USER ausente (.env ou ambiente)}"
  : "${POSTGRES_PASSWORD:?POSTGRES_PASSWORD ausente (.env ou ambiente)}"
  : "${POSTGRES_DB:?POSTGRES_DB ausente (.env ou ambiente)}"
  PGHOST="${PGHOST:-localhost}"
  PGPORT="${PGPORT:-5432}"
  DATABASE_URL="postgresql://${POSTGRES_USER}:${POSTGRES_PASSWORD}@${PGHOST}:${PGPORT}/${POSTGRES_DB}"
  log "DATABASE_URL montada de POSTGRES_* (${PGHOST}:${PGPORT}/${POSTGRES_DB})"
else
  log "usando DATABASE_URL do ambiente/.env"
fi
# Display seguro (sem senha) para logs/confirmação:
SAFE_URL="$(echo "$DATABASE_URL" | sed -E 's#(://[^:]+:)[^@]+@#\1***@#')"

PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -X -q)

# ── detecção compartilhada (usada no --dry-run e exibida no modo real) ──
detect_queries() {
  "${PSQL[@]}" -c \
"SELECT user_id, name, COUNT(*) AS n FROM categories
  WHERE user_id IS NOT NULL GROUP BY 1,2 HAVING COUNT(*) > 1 ORDER BY 1,2;"
  "${PSQL[@]}" -c \
"SELECT user_id, name, COUNT(*) AS n FROM payment_methods
  WHERE user_id IS NOT NULL GROUP BY 1,2 HAVING COUNT(*) > 1 ORDER BY 1,2;"
  "${PSQL[@]}" -c \
"SELECT user_id, name, COUNT(*) AS n FROM income_categories
  WHERE user_id IS NOT NULL GROUP BY 1,2 HAVING COUNT(*) > 1 ORDER BY 1,2;"
}

# ── --dry-run: SÓ SELECTs, sem BEGIN/ALTER/DELETE ─────────────
if [ "$DRY_RUN" -eq 1 ]; then
  log "DRY-RUN contra $SAFE_URL — somente SELECTs de detecção (nada será alterado)"
  detect_queries
  ok "dry-run concluído: 0 linhas acima = pronto p/ migrar; com linhas = rode a migração real"
  exit 0
fi

# ── confirmação ───────────────────────────────────────────────
if [ "$ASSUME_YES" -ne 1 ]; then
  echo "Alvo: $SAFE_URL"
  echo "Passos: 1) pg_isready  2) 02_dedup.sql  3) 03_hardening.sql  4) verificações  5) smoke+rollback"
  read -r -p "Aplicar a migração? [y/N] " ans
  case "${ans:-}" in
    [yY][eE][sS]|[yY]) log "confirmação recebida" ;;
    *) fail "migração cancelada pelo usuário" ;;
  esac
fi

# ── 1) banco acessível? ───────────────────────────────────────
log "[1/5] pg_isready — $SAFE_URL"
if command -v pg_isready >/dev/null; then
  pg_isready -d "$DATABASE_URL" -t 5 || fail "banco inacessível (pg_isready)"
else
  warn "pg_isready ausente — fallback: SELECT 1 via psql"
  "${PSQL[@]}" -c "SELECT 1;" >/dev/null || fail "banco inacessível (SELECT 1)"
fi
ok "banco acessível"

# ── 2) dedup ──────────────────────────────────────────────────
log "[2/5] dedup — $DEDUP_SQL"
"${PSQL[@]}" -f "$DEDUP_SQL"
ok "dedup aplicado (NOTICEs acima mostram FKs re-apontadas e duplicatas removidas)"

# ── 3) hardening ──────────────────────────────────────────────
log "[3/5] hardening — $HARDENING_SQL (idempotente)"
"${PSQL[@]}" -f "$HARDENING_SQL"
ok "hardening aplicado"

# ── 4) verificações ───────────────────────────────────────────
log "[4/5] verificações pós-migrate"

log "-- refresh_tokens existe?"
"${PSQL[@]}" -c "SELECT to_regclass('public.refresh_tokens') AS refresh_tokens;"
[ "$("${PSQL[@]}" -tA -c "SELECT to_regclass('public.refresh_tokens') IS NOT NULL;")" = "t" ] \
  || fail "tabela public.refresh_tokens não encontrada"

log "-- índices uq_* (esperado: 3 linhas)"
"${PSQL[@]}" -c \
"SELECT indexname FROM pg_indexes
  WHERE schemaname = 'public'
    AND indexname IN ('uq_categories_user_name','uq_payment_methods_user_name','uq_income_categories_user_name')
  ORDER BY 1;"
UQ_COUNT="$("${PSQL[@]}" -tA -c \
"SELECT COUNT(*) FROM pg_indexes
  WHERE schemaname = 'public'
    AND indexname IN ('uq_categories_user_name','uq_payment_methods_user_name','uq_income_categories_user_name');")"
[ "$UQ_COUNT" = "3" ] || fail "esperados 3 índices uq_*, encontrados: $UQ_COUNT"

log "-- triggers (esperado: trg_legal_balance + 3x *_updated_at + balances pré-existentes)"
"${PSQL[@]}" -c \
"SELECT tgname, tgrelid::regclass AS tabela FROM pg_trigger
  WHERE NOT tisinternal ORDER BY 1;"
for trg in trg_legal_balance trg_savings_goals_updated_at trg_phys_debtors_updated_at trg_legal_debtors_updated_at; do
  [ "$("${PSQL[@]}" -tA -c "SELECT COUNT(*) FROM pg_trigger WHERE tgname = '$trg' AND NOT tisinternal;")" -ge 1 ] \
    || fail "trigger $trg não encontrado"
done
ok "verificações estruturais OK (refresh_tokens + 3 uq_* + 4 triggers)"

# ── 5) smoke INSERT + ROLLBACK (não persiste) ─────────────────
log "[5/5] smoke — INSERT em refresh_tokens dentro de txn com ROLLBACK"
"${PSQL[@]}" <<'SQL'
BEGIN;
WITH new_user AS (
  INSERT INTO users (email, password_hash)
  VALUES ('smoke_migrate_check@example.invalid', 'smoke')
  RETURNING id
)
INSERT INTO refresh_tokens (user_id, jti, expires_at)
SELECT id, 'smoke_migrate_check', NOW() + INTERVAL '5 minutes'
FROM new_user;
SELECT id, user_id, jti, expires_at, revoked FROM refresh_tokens WHERE jti = 'smoke_migrate_check';
ROLLBACK;
SELECT COUNT(*) AS smoke_residue FROM refresh_tokens WHERE jti = 'smoke_migrate_check'; -- esperado: 0
SQL
[ "$("${PSQL[@]}" -tA -c "SELECT COUNT(*) FROM refresh_tokens WHERE jti = 'smoke_migrate_check';")" = "0" ] \
  || fail "smoke deixou resíduo (jti smoke_migrate_check persistiu)"
ok "smoke OK — INSERT funcionou e ROLLBACK limpou (resíduo = 0)"

echo ""
echo "🎉 Migração concluída com sucesso em $SAFE_URL"
echo "   Valide com as queries em scripts/migrate/README.md (seção Pós-migrate)."
