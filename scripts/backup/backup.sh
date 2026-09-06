#!/usr/bin/env bash
#
# backup.sh — backup lógico do PostgreSQL (financial-dashboard).
#
# O que faz:
#   1. Roda pg_dump (-Fc, --clean --if-exists) dentro do serviço `postgres`
#      via `docker compose exec -T` (usa --env-file .env do projeto).
#   2. Salva em $BACKUP_DIR/financeiro_YYYYMMDD_HHMMSS.dump (padrão: ./backups/).
#   3. Atualiza o symlink $BACKUP_DIR/latest.dump -> último dump.
#   4. Rotaciona: mantém somente os 7 dumps mais recentes.
#
# Uso:
#   ./scripts/backup/backup.sh
#   BACKUP_DIR=/mnt/nas/financeiro ./scripts/backup/backup.sh
#   Cron:
#     0 2 * * * /home/pandora/Documents/PROJETOS/financial-dashboard/scripts/backup/backup.sh >> /var/log/fin_backup.log 2>&1
#
# Variáveis de ambiente:
#   BACKUP_DIR     Diretório de destino (padrão: <repo>/backups).
#   POSTGRES_USER  Usuário do banco (lido do .env via compose; fallback: $PGUSER).
#   POSTGRES_DB    Banco de dados (lido do .env via compose; fallback: $PGDATABASE).
#
# Exit codes:
#   0 — sucesso | 1 — falha no dump/rotate | 2 — erro de configuração/ambiente.
#
set -euo pipefail

# ── Resolve raiz do projeto (este script vive em <repo>/scripts/backup/) ──
SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
cd -- "${PROJECT_ROOT}"

COMPOSE_FILE="${COMPOSE_FILE:-${PROJECT_ROOT}/docker-compose.yml}"
ENV_FILE="${ENV_FILE:-${PROJECT_ROOT}/.env}"
BACKUP_DIR="${BACKUP_DIR:-${PROJECT_ROOT}/backups}"
RETENTION="${RETENTION:-7}"

log()  { printf '[%s] %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$*"; }
fail() { log "ERRO: $*" >&2; exit "${2:-1}"; }

# ── Pré-condições (idempotente: nunca derruba nada, só verifica) ──
command -v docker >/dev/null 2>&1 || { log "ERRO: 'docker' não encontrado no PATH." >&2; exit 2; }
docker compose version >/dev/null 2>&1 || { log "ERRO: plugin 'docker compose' indisponível." >&2; exit 2; }
[[ -f "${COMPOSE_FILE}" ]] || { log "ERRO: compose não encontrado: ${COMPOSE_FILE}" >&2; exit 2; }

# Carrega .env (sem exportar segredos para log) para descobrir USER/DB.
# O compose usa --env-file .env de qualquer forma; aqui é só para montar o pg_dump.
if [[ -f "${ENV_FILE}" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "${ENV_FILE}"
  set +a
fi

EFFECTIVE_USER="${POSTGRES_USER:-${PGUSER:-}}"
EFFECTIVE_DB="${POSTGRES_DB:-${PGDATABASE:-}}"
[[ -n "${EFFECTIVE_USER}" ]] || { log "ERRO: defina POSTGRES_USER (ou PGUSER)." >&2; exit 2; }
[[ -n "${EFFECTIVE_DB}" ]] || { log "ERRO: defina POSTGRES_DB (ou PGDATABASE)." >&2; exit 2; }

mkdir -p -- "${BACKUP_DIR}" || { log "ERRO: não foi possível criar ${BACKUP_DIR}" >&2; exit 2; }

TIMESTAMP="$(date '+%Y%m%d_%H%M%S')"
DUMP_FILE="${BACKUP_DIR}/financeiro_${TIMESTAMP}.dump"
TMP_FILE="${DUMP_FILE}.tmp"

log "Iniciando backup: db='${EFFECTIVE_DB}' user='${EFFECTIVE_USER}' dest='${DUMP_FILE}'"

# ── Dump (arquivo temporário + mv atômico: re-execução nunca deixa meio-arquivo) ──
COMPOSE_ARGS=(--env-file "${ENV_FILE}" -f "${COMPOSE_FILE}")
if [[ -f "${ENV_FILE}" ]]; then
  :
else
  # Sem .env, o compose falha nas interpolações :?... — monta args sem env-file.
  COMPOSE_ARGS=(-f "${COMPOSE_FILE}")
  log "AVISO: ${ENV_FILE} ausente; usando apenas PGUSER/PGDATABASE do ambiente."
fi

if ! docker compose "${COMPOSE_ARGS[@]}" exec -T postgres \
    pg_dump -U "${EFFECTIVE_USER}" -d "${EFFECTIVE_DB}" \
    --clean --if-exists -Fc > "${TMP_FILE}"; then
  rm -f -- "${TMP_FILE}"
  log "ERRO: pg_dump falhou (container 'postgres' no ar? 'docker compose ps')." >&2
  exit 1
fi

[[ -s "${TMP_FILE}" ]] || { rm -f -- "${TMP_FILE}"; log "ERRO: dump vazio (0 bytes)." >&2; exit 1; }
mv -- "${TMP_FILE}" "${DUMP_FILE}"

SIZE="$(du -h -- "${DUMP_FILE}" | cut -f1)"
log "Dump OK: ${DUMP_FILE} (${SIZE})"

# ── Symlink latest.dump (relativo: portável se o dir for movido) ──
ln -sfn "$(basename -- "${DUMP_FILE}")" "${BACKUP_DIR}/latest.dump"
log "Symlink atualizado: ${BACKUP_DIR}/latest.dump -> $(basename -- "${DUMP_FILE}")"

# ── Rotação: mantém os $RETENTION mais recentes (idempotente) ──
mapfile -t OLD_DUMPS < <(ls -1t "${BACKUP_DIR}"/financeiro_*.dump 2>/dev/null | tail -n "+$((RETENTION + 1))" || true)
if ((${#OLD_DUMPS[@]} > 0)); then
  log "Rotacionando: removendo ${#OLD_DUMPS[@]} dump(s) antigo(s) (retenção=${RETENTION})."
  rm -f -- "${OLD_DUMPS[@]}" || { log "ERRO: falha ao remover dumps antigos." >&2; exit 1; }
else
  log "Rotação: nada a remover (retenção=${RETENTION})."
fi

log "Backup concluído com sucesso (exit 0)."
