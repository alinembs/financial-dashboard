#!/usr/bin/env bash
#
# restore.sh — restaura um dump .dump (formato custom, -Fc) no PostgreSQL.
#
# Uso:
#   ./scripts/backup/restore.sh backups/financeiro_20250101_020000.dump
#   ./scripts/backup/restore.sh backups/latest.dump --yes   # pula confirmação (CI/cron)
#
# Fluxo:
#   1. Valida o arquivo de dump.
#   2. Tira um BACKUP DE SEGURANÇA do estado atual (via backup.sh) — aborta se falhar.
#   3. Pede confirmação interativa (a menos que --yes).
#   4. Copia o dump para dentro do container (docker cp -> /tmp) e roda
#      pg_restore --clean --if-exists -d <db> (necessário porque pg_restore -Fc
#      precisa do arquivo acessível no container, não via stdin).
#
# Exit codes:
#   0 — sucesso | 1 — falha no restore | 2 — erro de uso/configuração.
#
# ─────────────────────────────────────────────────────────────────────────────
# NOTA PITR (Point-In-Time Recovery) — LEIA ANTES DE PRECISAR:
# ─────────────────────────────────────────────────────────────────────────────
# Este restore é um SNAPSHOT LÓGICO (pg_dump -Fc): volta o banco ao instante do
# dump. NÃO é PITR — transações após o dump são perdidas.
#
# Para PITR real (ex.: "voltar para ontem às 14:32"), o projeto precisaria de:
#   1. WAL archiving no postgres:
#        archive_mode = on
#        archive_command = 'cp %p /var/lib/postgresql/wal_archive/%f'
#      (montar um volume p/ /var/lib/postgresql/wal_archive no compose)
#   2. Base backup periódico:
#        docker compose exec postgres pg_basebackup -U $POSTGRES_USER -D /tmp/base -Ft -z
#   3. Restore PITR:
#        a. parar o postgres; limpar $PGDATA;
#        b. extrair o base backup em $PGDATA;
#        c. criar recovery.signal com:
#             restore_command = 'cp /var/lib/postgresql/wal_archive/%f %p'
#             recovery_target_time = '2025-01-10 14:32:00-03'
#        d. subir o postgres e acompanhar os logs até "recovery complete".
# Hoje (só pg_dump diário) o RPO ~= 24h. Se o negócio exigir RPO menor, implemente
# WAL archiving + pg_basebackup antes do incidente, e TESTE o procedimento acima.
# ─────────────────────────────────────────────────────────────────────────────
#
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
cd -- "${PROJECT_ROOT}"

COMPOSE_FILE="${COMPOSE_FILE:-${PROJECT_ROOT}/docker-compose.yml}"
ENV_FILE="${ENV_FILE:-${PROJECT_ROOT}/.env}"
BACKUP_SCRIPT="${BACKUP_SCRIPT:-${SCRIPT_DIR}/backup.sh}"

log()  { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }

usage() {
  cat >&2 <<'EOF'
Uso: restore.sh <arquivo.dump> [--yes]

  <arquivo.dump>  dump no formato custom (-Fc), ex. backups/financeiro_*.dump
  --yes           pula a confirmação interativa (uso não-interativo/CI)

Exemplos:
  ./scripts/backup/restore.sh backups/latest.dump
  ./scripts/backup/restore.sh backups/financeiro_20250101_020000.dump --yes
EOF
  exit 2
}

# ── Parse de argumentos ──
DUMP="${1:-}"
ASSUME_YES=0
for arg in "${@:2}"; do
  case "${arg}" in
    --yes|-y) ASSUME_YES=1 ;;
    -h|--help) usage ;;
    *) log "ERRO: opção desconhecida: ${arg}" >&2; usage ;;
  esac
done
[[ -n "${DUMP}" ]] || usage
[[ "${DUMP}" == "--yes" || "${DUMP}" == "-y" ]] && { log "ERRO: informe o arquivo .dump antes de --yes." >&2; usage; }

# Resolve symlink (latest.dump) para exibir o arquivo real.
if [[ -L "${DUMP}" ]]; then
  log "Resolvendo symlink: ${DUMP} -> $(readlink -- "${DUMP}")"
  DUMP="$(readlink -f -- "${DUMP}")"
fi
[[ -f "${DUMP}" ]] || { log "ERRO: arquivo não encontrado: ${DUMP}" >&2; exit 2; }
[[ -s "${DUMP}" ]] || { log "ERRO: arquivo vazio: ${DUMP}" >&2; exit 2; }
if [[ "${DUMP}" != *.dump ]]; then
  log "AVISO: '${DUMP}' não termina em .dump — seguindo mesmo assim (esperado: dump -Fc)."
fi

# ── Pré-condições ──
command -v docker >/dev/null 2>&1 || { log "ERRO: 'docker' não encontrado no PATH." >&2; exit 2; }
docker compose version >/dev/null 2>&1 || { log "ERRO: plugin 'docker compose' indisponível." >&2; exit 2; }
[[ -f "${COMPOSE_FILE}" ]] || { log "ERRO: compose não encontrado: ${COMPOSE_FILE}" >&2; exit 2; }

if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
  COMPOSE_ARGS=(--env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")
else
  COMPOSE_ARGS=(-f "${COMPOSE_FILE}")
  log "AVISO: ${ENV_FILE} ausente; usando apenas PGUSER/PGDATABASE do ambiente."
fi

EFFECTIVE_USER="${POSTGRES_USER:-${PGUSER:-}}"
EFFECTIVE_DB="${POSTGRES_DB:-${PGDATABASE:-}}"
[[ -n "${EFFECTIVE_USER}" ]] || { log "ERRO: defina POSTGRES_USER (ou PGUSER)." >&2; exit 2; }
[[ -n "${EFFECTIVE_DB}" ]] || { log "ERRO: defina POSTGRES_DB (ou PGDATABASE)." >&2; exit 2; }

# Container do serviço postgres (nome fixo financial_db no compose; resolve via compose).
PG_CONTAINER="$(docker compose "${COMPOSE_ARGS[@]}" ps -q postgres 2>/dev/null || true)"
[[ -n "${PG_CONTAINER}" ]] || PG_CONTAINER="financial_db"
if ! docker ps --format '{{.ID}}' | grep -q .; then
  log "AVISO: nenhum container rodando — o serviço 'postgres' precisa estar no ar."
fi

DUMP_SIZE="$(du -h -- "${DUMP}" | cut -f1)"
DUMP_ABS="$(readlink -f -- "${DUMP}")"

# ── 1. Backup de segurança do estado ATUAL (aborta o restore se falhar) ──
log "Passo 1/3: backup de segurança do estado atual antes do restore..."
if [[ -x "${BACKUP_SCRIPT}" ]]; then
  if ! "${BACKUP_SCRIPT}"; then
    log "ERRO: backup de segurança FALHOU — restore abortado para não perder dados." >&2
    exit 1
  fi
else
  log "ERRO: script de backup não encontrado/executável: ${BACKUP_SCRIPT}" >&2
  exit 2
fi

# ── 2. Confirmação interativa ──
if ((ASSUME_YES == 0)); then
  cat <<EOF
──────────────────────────────────────────────
 ATENÇÃO: restore DESTRUTIVO (pg_restore --clean --if-exists)
  Dump : ${DUMP_ABS} (${DUMP_SIZE})
  Alvo : db='${EFFECTIVE_DB}' user='${EFFECTIVE_USER}' (serviço 'postgres')
  Backup de segurança: feito acima (confira o log).
──────────────────────────────────────────────
EOF
  read -r -p "Confirma o restore? [s/N] " ANSWER
  case "${ANSWER}" in
    s|S|sim|SIM|y|Y|yes|YES) log "Confirmação recebida. Prosseguindo." ;;
    *) log "Restore cancelado pelo usuário (exit 0, nada foi alterado pelo restore)."; exit 0 ;;
  esac
else
  log "Passo 2/3: confirmação pulada (--yes). Alvo db='${EFFECTIVE_DB}'."
fi

# ── 3. Restore via docker cp + pg_restore dentro do container ──
REMOTE_TMP="/tmp/restore_$(date '+%Y%m%d_%H%M%S').dump"
cleanup_remote() { docker exec "${PG_CONTAINER}" rm -f -- "${REMOTE_TMP}" >/dev/null 2>&1 || true; }
trap cleanup_remote EXIT

log "Passo 3/3: copiando dump para ${PG_CONTAINER}:${REMOTE_TMP} ..."
docker cp -- "${DUMP_ABS}" "${PG_CONTAINER}:${REMOTE_TMP}" \
  || { log "ERRO: docker cp falhou (container '${PG_CONTAINER}' no ar?)." >&2; exit 1; }

log "Executando pg_restore --clean --if-exists ..."
if docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
    pg_restore -U "${EFFECTIVE_USER}" --clean --if-exists -d "${EFFECTIVE_DB}" "${REMOTE_TMP}"; then
  log "Restore concluído com sucesso: ${DUMP_ABS} -> db='${EFFECTIVE_DB}' (exit 0)."
else
  log "ERRO: pg_restore falhou. O backup de segurança acima preserva o estado anterior." >&2
  log "Dica: verifique com pg_restore --list ${REMOTE_TMP} (dentro do container) e os logs do postgres." >&2
  exit 1
fi
