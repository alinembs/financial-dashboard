# scripts/migrate — Kit de migração wave 1 (hardening)

> Aplica `db/03_hardening.sql` em bancos **existentes** com segurança.
> Arquivos aqui: `migrate.sh` (orquestra), `02_dedup.sql` (fusão de
> duplicatas), este `README.md`. **Nada aqui edita** `db/03_hardening.sql`,
> `docker-compose.yml` ou `api/*`.

---

## 1. Quando usar

| Situação | Ação |
|---|---|
| **DB criado ANTES da wave 1** (sem `refresh_tokens`, sem `uq_*`, sem `trg_legal_balance`) | **Rode este kit**: `migrate.sh` (dedup → hardening → verificações → smoke) |
| **Fresh clone** (`docker compose down -v && docker compose up -d`) | **Não rode nada**: o compose já monta `db/03_hardening.sql` como `04_hardening.sql` no initdb (ordem: `01_init` → `02_seeds` → `03_expand` → `04_hardening`) |

Como saber em qual caso estou? (rode contra o banco atual):

```sql
SELECT to_regclass('public.refresh_tokens') AS refresh_tokens;  -- NULL = precisa migrar
SELECT indexname FROM pg_indexes WHERE indexname LIKE 'uq\_%';   -- 0 linhas = precisa migrar
```

## 2. Ordem de execução

```
01 db/init.sql  →  02 db/02_expand.sql  →  (este kit) scripts/migrate/02_dedup.sql
→  db/03_hardening.sql  →  verificações + smoke (dentro do migrate.sh)
```

O `migrate.sh` executa exatamente nesta ordem; `02_dedup.sql` **sempre antes**
do hardening, porque os `UNIQUE` parciais `uq_*_user_name` falham se ainda
houver duplicatas `(user_id, name)`.

## 3. Como rodar

Da **raiz do repo** (o script resolve os caminhos sozinho):

```bash
# 1) Só detecção — seguro, não altera nada (comece por aqui)
./scripts/migrate/migrate.sh --dry-run

# 2) Migração real com confirmação interativa
./scripts/migrate/migrate.sh

# 3) Migração real sem confirmação (CI / automação)
./scripts/migrate/migrate.sh --yes
```

Conexão: usa `$DATABASE_URL` se definido; senão monta de `.env`
(`POSTGRES_USER/PASSWORD/DB` + `PGHOST`/`PGPORT`, default `localhost:5432`).
A senha **nunca** aparece nos logs (exibida como `***`).

O que cada passo faz:

1. `pg_isready` — aborta se o banco estiver inacessível.
2. `02_dedup.sql` — transação única: SELECTs de detecção → re-aponta
   `transactions.category_id` / `transactions.payment_method_id` /
   `incomes.category_id` para o survivor `MIN(ctid)` → DELETE das duplicatas
   (só `user_id IS NOT NULL`; globais intactas) → `RAISE NOTICE` com contagens.
3. `db/03_hardening.sql` — idempotente (pode re-rodar).
4. Verificações — `refresh_tokens` existe, 3 índices `uq_*`, 4 triggers
   (`trg_legal_balance`, `trg_*_updated_at`); falha com `❌ FAIL` se algo faltar.
5. Smoke — `INSERT` em `refresh_tokens` (usuário temporário) + `ROLLBACK`;
   depois confirma resíduo `= 0`. Nada persiste.

Sanity sem banco (só valida sintaxe/ferramentas):

```bash
bash -n scripts/migrate/migrate.sh && echo "bash syntax OK"
psql --version   # ou: docker exec financial_db psql --version
```

## 4. Como reverter (rollback manual)

> ⚠️ Reverter derruba a persistência de refresh tokens: **todos os usuários
> precisarão fazer login novamente** (ver seção 5). Não há perda de
> transações/receitas/metas — só sessões.

```sql
-- triggers do hardening
DROP TRIGGER IF EXISTS trg_legal_balance            ON legal_debt_payments;
DROP TRIGGER IF EXISTS trg_savings_goals_updated_at ON savings_goals;
DROP TRIGGER IF EXISTS trg_phys_debtors_updated_at  ON physical_debtors;
DROP TRIGGER IF EXISTS trg_legal_debtors_updated_at ON legal_debtors;
DROP FUNCTION IF EXISTS update_legal_balance();
DROP FUNCTION IF EXISTS set_updated_at();

-- CHECKs anti-saldo-negativo
ALTER TABLE savings_goals    DROP CONSTRAINT IF EXISTS chk_savings_current_nonneg;
ALTER TABLE physical_debtors DROP CONSTRAINT IF EXISTS chk_phys_balance_nonneg;
ALTER TABLE legal_debtors    DROP CONSTRAINT IF EXISTS chk_legal_outstanding_nonneg;

-- FKs transactions: volta ao comportamento original (NO ACTION).
-- O hardening recriou as FKs com ON DELETE SET NULL; para reverter,
-- derrube e recrie SEM a cláusula (nomes originais preservados):
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_category_id_fkey;
ALTER TABLE transactions DROP CONSTRAINT IF EXISTS transactions_payment_method_id_fkey;
ALTER TABLE transactions
  ADD CONSTRAINT transactions_category_id_fkey
  FOREIGN KEY (category_id) REFERENCES categories(id);
ALTER TABLE transactions
  ADD CONSTRAINT transactions_payment_method_id_fkey
  FOREIGN KEY (payment_method_id) REFERENCES payment_methods(id);

-- UNIQUEs parciais
DROP INDEX IF EXISTS uq_categories_user_name;
DROP INDEX IF EXISTS uq_payment_methods_user_name;
DROP INDEX IF EXISTS uq_income_categories_user_name;

-- persistência de refresh tokens (encerra todas as sessões)
DROP TABLE IF EXISTS refresh_tokens;
```

Dedup **não tem revert**: linhas duplicadas fundidas não podem ser
desfundidas automaticamente — restaure de backup (`scripts/backup/`) se preciso.

## 5. Aviso: sessões antigas morrem → novo login

A API guardava refresh JTIs num `Set` **em memória**. Após o hardening+deploy,
a fonte da verdade passa a ser a tabela `refresh_tokens`:

- Refresh tokens emitidos **antes** da migração são desconhecidos da tabela →
  `POST /refresh` retorna `401` → o frontend deve redirecionar para o login.
- O ROLLBACK do deploy (seção 4) também invalida tudo (`DROP TABLE`).
- Comunique aos usuários: **"faça login novamente após a atualização"**.
- Limpeza periódica (manual ou cron) de tokens velhos:
  ```sql
  DELETE FROM refresh_tokens WHERE revoked = TRUE OR expires_at < NOW() - INTERVAL '30 days';
  ```

## 6. Como validar pós-migrate (queries)

```sql
-- tabela + forma (colunas esperadas)
SELECT to_regclass('public.refresh_tokens') AS tabela;
\d refresh_tokens

-- UNIQUEs parciais (esperado: 3 linhas)
SELECT indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public' AND indexname LIKE 'uq\_%'
ORDER BY 1;

-- triggers (esperado: trg_legal_balance + 3x *_updated_at + balances pré-existentes)
SELECT tgname, tgrelid::regclass AS tabela
FROM pg_trigger WHERE NOT tisinternal ORDER BY 1;

-- CHECKs anti-saldo-negativo (esperado: 3 linhas)
SELECT conname, conrelid::regclass AS tabela
FROM pg_constraint
WHERE conname IN ('chk_savings_current_nonneg','chk_phys_balance_nonneg','chk_legal_outstanding_nonneg');

-- FKs transactions com SET NULL (esperado: confdeltype = 'n' nas 2 linhas)
SELECT conname, conrelid::regclass AS tabela, confdeltype
FROM pg_constraint
WHERE conname IN ('transactions_category_id_fkey','transactions_payment_method_id_fkey');
-- confdeltype: a=NO ACTION · r=RESTRICT · n=SET NULL · c=CASCADE · d=SET DEFAULT

-- zero duplicatas restantes (esperado: 0 linhas em cada)
SELECT user_id, name, COUNT(*) FROM categories
 WHERE user_id IS NOT NULL GROUP BY 1,2 HAVING COUNT(*) > 1;
SELECT user_id, name, COUNT(*) FROM payment_methods
 WHERE user_id IS NOT NULL GROUP BY 1,2 HAVING COUNT(*) > 1;
SELECT user_id, name, COUNT(*) FROM income_categories
 WHERE user_id IS NOT NULL GROUP BY 1,2 HAVING COUNT(*) > 1;

-- nenhuma transação/receita órfã após a fusão (esperado: 0 em cada)
SELECT COUNT(*) AS tx_categoria_orfa FROM transactions t
  LEFT JOIN categories c ON c.id = t.category_id
 WHERE t.category_id IS NOT NULL AND c.id IS NULL;
SELECT COUNT(*) AS tx_pm_orfa FROM transactions t
  LEFT JOIN payment_methods p ON p.id = t.payment_method_id
 WHERE t.payment_method_id IS NOT NULL AND p.id IS NULL;
SELECT COUNT(*) AS income_categoria_orfa FROM incomes i
  LEFT JOIN income_categories c ON c.id = i.category_id
 WHERE i.category_id IS NOT NULL AND c.id IS NULL;
```
