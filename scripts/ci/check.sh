#!/usr/bin/env bash
# Espelho local do CI (.github/workflows/ci.yml) — mesmos 5 checks.
# Uso: bash scripts/ci/check.sh   (rode da raiz do repo)
set -e

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$ROOT"

pass() { echo "✅ PASS: $1"; }
warn() { echo "⚠️  WARN: $1"; }
fail() { echo "❌ FAIL: $1"; exit 1; }

echo "== [1/5] api-lint (cd api && npm ci && npx eslint src) =="
command -v node >/dev/null || fail "node não encontrado"
command -v npm >/dev/null || fail "npm não encontrado"
(cd api && npm ci && npx eslint src) || fail "api-lint"
pass "api-lint"

echo "== [2/5] api-check (node --check server + middlewares/services) =="
node --check api/src/server.js || fail "api-check: src/server.js"
echo "OK api/src/server.js"
for f in api/src/middlewares/*.js api/src/services/*.js; do
  [ -e "$f" ] || continue
  node --check "$f" || fail "api-check: $f"
  echo "OK $f"
done
pass "api-check"

echo "== [3/5] frontend-typecheck (tsc WARNING + gate Wave 2) =="
command -v bun >/dev/null || fail "bun não encontrado (instale https://bun.sh)"
(cd frontend && bun install --frozen-lockfile)
# tsc tem 7 erros pré-existentes fora de escopo → não-bloqueante aqui;
# o BLOQUEIO local é só o gate Wave 2 (mesma regra do CI).
set +e
(cd frontend && bunx tsc --noEmit 2>&1 | tee /tmp/fd-tsc.log)
TSC_EXIT=${PIPESTATUS[0]:-0}
set -e
if [ "$TSC_EXIT" -ne 0 ]; then
  warn "tsc retornou exit=$TSC_EXIT (7 erros pré-existentes conhecidos — WARNING, não bloqueia)"
else
  echo "tsc limpo (zero erros)."
fi
if grep -Ei 'src/(types/index|lib/api|categor|income)[^ ]*\.tsx?' /tmp/fd-tsc.log; then
  fail "gate Wave 2: erro de tsc em types/index|api.ts|categories|income (devem estar limpos)"
fi
pass "frontend-typecheck (Wave 2 limpo)"

echo "== [4/5] compose-config (docker compose config --no-interpolate) =="
command -v docker >/dev/null || fail "docker não encontrado"
docker compose config --no-interpolate > /dev/null || fail "compose-config"
pass "compose-config"

echo "== [5/5] migrate-dryrun (psql --version + sanity 03_hardening) =="
FILE="db/03_hardening.sql"
[ -f "$FILE" ] || fail "arquivo $FILE não encontrado"
if command -v psql >/dev/null; then
  psql --version
else
  warn "psql não instalado localmente — pulando 'psql --version' (CI cobre)"
fi
if python3 -c "import pglast" 2>/dev/null; then
  python3 -c "import pglast; pglast.parse_sql(open('$FILE').read()); print('pglast parse OK: $FILE')"
else
  warn "pglast indisponível — usando fallback grep CREATE"
fi
grep -Ei -q '^\s*CREATE' "$FILE" || fail "migrate-dryrun: nenhum CREATE em $FILE"
grep -c -Ei '^\s*CREATE' "$FILE"
pass "migrate-dryrun"

echo ""
echo "🎉 Todos os 5 checks concluídos (typecheck global = WARNING; demais = bloqueantes)."
