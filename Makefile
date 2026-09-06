# financial-dashboard — atalhos locais
# Uso: make help | make up | make logs | make backup ...

COMPOSE := docker compose
ENV_FILE := .env

.PHONY: help env up down build rebuild restart ps logs status install lint typecheck check backup restore migrate migrate-dry-run shell-db clean

help: ## Lista comandos disponíveis
	@grep -E '^[a-zA-Z0-9_-]+:.*?## ' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

env: ## Cria .env a partir do .env.example (não sobrescreve)
	@test -f $(ENV_FILE) && echo ".env já existe — nada a fazer" || (cp .env.example $(ENV_FILE) && echo "Criado $(ENV_FILE). Edite senhas/JWT antes do up.")

up: ## Sobe postgres + api + frontend (build se preciso)
	$(COMPOSE) up -d --build
	$(COMPOSE) ps

down: ## Derruba containers (mantém volume do banco)
	$(COMPOSE) down

build: ## Rebuild das imagens (use após trocar VITE_API_URL)
	$(COMPOSE) build

rebuild: ## Rebuild sem cache + up
	$(COMPOSE) build --no-cache
	$(COMPOSE) up -d

restart: ## Reinicia todos os serviços
	$(COMPOSE) restart

ps: ## Lista containers e saúde
	$(COMPOSE) ps

logs: ## Logs agregados (CTRL+C sai). Use S=api para filtrar: make logs S=api
	$(COMPOSE) logs -f $(S)

status: ## Health da API + banco
	@curl -sf http://localhost:3101/health && echo || echo "API fora do ar"
	@$(COMPOSE) exec -T postgres pg_isready -U $${POSTGRES_USER:-finance_user} || true

install: ## Instala deps locais (api npm ci + frontend bun)
	cd api && npm ci
	cd frontend && (bun install --frozen-lockfile || npm install)

lint: ## ESLint api + frontend
	cd api && npm run lint
	cd frontend && npm run lint

typecheck: ## tsc --noEmit no frontend
	cd frontend && npm run typecheck

check: ## Espelho local do CI (lint + checks + compose config)
	bash scripts/ci/check.sh

backup: ## Dump do banco em backups/ (rotação 7 dias)
	bash scripts/backup/backup.sh

restore: ## Restore: make restore FILE=backups/latest.dump [YES=1]
	bash scripts/backup/restore.sh $(FILE) $(if $(YES),--yes,)

migrate: ## Aplica dedup + 03_hardening no banco existente
	bash scripts/migrate/migrate.sh --yes

migrate-dry-run: ## Só mostra duplicatas, sem alterar
	bash scripts/migrate/migrate.sh --dry-run

shell-db: ## psql dentro do container postgres
	$(COMPOSE) exec postgres psql -U $${POSTGRES_USER:-finance_user} -d $${POSTGRES_DB:-financeiro}

clean: ## Derruba TUDO incluindo volume do banco (APAGA DADOS — pede confirmação)
	@echo "Isso apaga o volume financial_postgres_data. Ctrl+C cancela, Enter continua." && read x
	$(COMPOSE) down -v
