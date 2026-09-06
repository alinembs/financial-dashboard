# Backup & Restore — financial-dashboard

Backup lógico do PostgreSQL (`financial_db`, volume `financial_postgres_data`)
com `pg_dump -Fc` + restore com `pg_restore --clean --if-exists`.

> Escopo: estes scripts **não alteram** `docker-compose.yml`, `.env`,
> `api/*`, `frontend/*` nem `db/*.sql`. Só leem `.env` (via
> `docker compose --env-file .env`) e escrevem em `backups/`.

## Quickstart

```bash
cd /home/pandora/Documents/PROJETOS/financial-dashboard

# 1. Subir o banco (uma vez)
docker compose up -d postgres
docker compose ps   # financial_db deve estar "healthy"

# 2. Backup manual
./scripts/backup/backup.sh
ls -la backups/    # financeiro_YYYYMMDD_HHMMSS.dump + latest.dump

# 3. Restore (pede confirmação e tira backup de segurança antes)
./scripts/backup/restore.sh backups/latest.dump
# sem interação (CI/cron):
./scripts/backup/restore.sh backups/financeiro_20250101_020000.dump --yes
```

Variáveis suportadas:

| Var | Padrão | Efeito |
|---|---|---|
| `BACKUP_DIR` | `<repo>/backups` | destino dos `.dump` e do `latest.dump` |
| `POSTGRES_USER` / `PGUSER` | (do `.env`) | usuário do `pg_dump`/`pg_restore` |
| `POSTGRES_DB` / `PGDATABASE` | (do `.env`) | banco alvo |
| `RETENTION` | `7` | nº de dumps mantidos (rotação) |
| `COMPOSE_FILE` / `ENV_FILE` | compose/`.env` do repo | override p/ testes |

```bash
BACKUP_DIR=/mnt/nas/financeiro ./scripts/backup/backup.sh
```

## Agendamento (cron)

Exemplo — todo dia às 02:00, anexando ao log do sistema:

```cron
0 2 * * * /home/pandora/Documents/PROJETOS/financial-dashboard/scripts/backup/backup.sh >> /var/log/fin_backup.log 2>&1
```

Passos:

```bash
# 1. Permissão de escrita no log (uma vez, como root):
sudo touch /var/log/fin_backup.log
sudo chown "$USER:$USER" /var/log/fin_backup.log   # ou use um log no $HOME

# 2. Instalar o cron do usuário atual:
(crontab -l 2>/dev/null; echo "0 2 * * * /home/pandora/Documents/PROJETOS/financial-dashboard/scripts/backup/backup.sh >> /var/log/fin_backup.log 2>&1") | crontab -

# 3. Conferir:
crontab -l | grep backup
```

Notas:

- O cron roda com `PATH` mínimo — os scripts usam caminhos absolutos
  resolvidos a partir da própria localização, mas garanta que `docker`
  esteja no `PATH` do cron (ou defina `PATH=/usr/local/bin:/usr/bin:/bin`
  no topo do crontab).
- Exit codes: `0` sucesso · `1` falha de dump/restore · `2` erro de
  configuração/uso. Com `set -euo pipefail`, qualquer etapa falha aborta.
- O `backup.sh` é idempotente: pode rodar N vezes (arquivo por timestamp +
  `mv` atômico + rotação dos 7 mais recentes).

## Onde ficam os dumps (gitignore)

- Padrão: `<repo>/backups/financeiro_YYYYMMDD_HHMMSS.dump`
- `backups/latest.dump` é um **symlink** para o dump mais recente
  (útil para o restore e para jobs que sempre pegam o último).
- **Nunca commite dumps** (contêm dados reais/segredos). Adicione ao
  `.gitignore` do repo:

  ```gitignore
  # ── backups locais (pg_dump -Fc, podem conter dados sensíveis) ──
  backups/
  *.dump
  ```

  > Os scripts funcionam com ou sem essa linha; ela só evita vazamento
  > acidental via git.

## Testar o restore SEM perder dados (DB temporário)

A forma segura é restaurar num PostgreSQL **descartável** em porta e
volume separados — o `financial_db` original nem é tocado:

```bash
cd /home/pandora/Documents/PROJETOS/financial-dashboard

# 1. Sobe um postgres temporário (porta 5433, volume próprio)
docker run -d --name fin_restore_test \
  -e POSTGRES_DB=financeiro_test -e POSTGRES_USER=finance_user \
  -e POSTGRES_PASSWORD=test_only \
  -p 127.0.0.1:5433:5432 postgres:15-alpine
sleep 8
docker exec fin_restore_test pg_isready -U finance_user -d financeiro_test

# 2. Copia o dump p/ dentro e restaura lá
docker cp backups/latest.dump fin_restore_test:/tmp/test.dump
docker exec fin_restore_test pg_restore -U finance_user \
  --clean --if-exists -d financeiro_test /tmp/test.dump

# 3. Valida (ex.: contagens por tabela — ajuste aos seus dados/seeds)
docker exec fin_restore_test psql -U finance_user -d financeiro_test -c \
  "SELECT 'users' t, COUNT(*) FROM users UNION ALL \
   SELECT 'transactions', COUNT(*) FROM transactions UNION ALL \
   SELECT 'categories', COUNT(*) FROM categories;"

# 4. Limpa tudo (container + volume anônimo; o financial_db segue intacto)
docker rm -f fin_restore_test
docker volume prune -f   # opcional; remove volumes anônimos órfãos
```

Alternativa sem Docker extra: `./scripts/backup/restore.sh` **sempre**
tira um backup de segurança antes (`backup.sh`) e pede confirmação —
então mesmo um restore no banco real tem rede de proteção. Mas para
validar um dump desconhecido, prefira o DB temporário acima.

Outras verificações úteis:

```bash
du -sh backups/                                   # tamanho total
ls -la --time-style=long-iso backups/             # datas dos dumps
docker compose exec -T postgres pg_restore --list /tmp/test.dump | head  # inspeciona conteúdo (no container)
```

## Tamanho & retenção

- Formato `-Fc` (custom, comprimido): tipicamente **5–10× menor** que SQL
  texto. Monitore com `du -sh backups/` e `du -h backups/*.dump | sort -h`.
- Retenção padrão: **últimos 7 dumps** (`RETENTION=7`, ~7 dias no cron
  diário). Ajuste: `RETENTION=30 ./scripts/backup/backup.sh`.
- RPO com cron diário ≈ **24h** (snapshot lógico — sem PITR; ver bloco
  "NOTA PITR" no topo de `restore.sh` para evoluir a RPO com WAL archiving
  + `pg_basebackup`).
- Validação sintática (sem subir containers nem rodar dump real):

  ```bash
  bash -n scripts/backup/backup.sh && bash -n scripts/backup/restore.sh && echo SYNTAX_OK
  shellcheck -n scripts/backup/backup.sh scripts/backup/restore.sh  # se instalado
  ```
