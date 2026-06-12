# 💰 Painel Financeiro Pessoal — Parte 1: Banco de Dados

> PostgreSQL 15 em Docker com schema completo, views, funções PL/pgSQL e dados iniciais.

---

## Estrutura de Arquivos

```
financial-dashboard/
├── docker-compose.yml      ← Serviços postgres + pgadmin
├── .env.example            ← Variáveis de ambiente (copie para .env)
├── README.md               ← Este arquivo
└── db/
    ├── init.sql            ← DDL: tabelas, índices, views, funções
    └── seeds.sql           ← Dados iniciais: categorias, pagamentos, demo
```

---

## Pré-requisitos

- [Docker](https://docs.docker.com/get-docker/) ≥ 24.x
- [Docker Compose](https://docs.docker.com/compose/) plugin ≥ 2.x

Verifique com:

```bash
docker --version
docker compose version
```

---

## Início Rápido

### 1. Clone / baixe os arquivos e entre na pasta

```bash
cd financial-dashboard
```

### 2. Configure as variáveis de ambiente

```bash
cp .env.example .env
# Edite .env com suas credenciais (opcional para desenvolvimento local)
```

### 3. Suba os containers

```bash
docker compose up -d
```

Aguarde o container ficar saudável (~10-15 s):

```bash
docker compose ps
# Status de financial_db deve ser "healthy"
```

### 4. Verifique os logs (opcional)

```bash
docker compose logs postgres
```

Você verá as mensagens de execução de `init.sql` e `seeds.sql`.

---

## Conexão ao Banco

### Via psql (terminal)

```bash
docker exec -it financial_db psql -U finance_user -d financeiro
```

Ou de fora do container (precisa do psql instalado localmente):

```bash
psql -h localhost -p 5432 -U finance_user -d financeiro
```

### Via pgAdmin (interface visual)

Acesse: **http://localhost:5050**

| Campo    | Valor                       |
|----------|-----------------------------|
| Email    | `admin@financeiro.local`    |
| Senha    | `pgadmin_pass_2024`         |

Após logar, adicione um servidor:
1. Botão direito em **Servers** → **Register** → **Server**
2. **General** → Name: `Financeiro Local`
3. **Connection**:
   - Host: `postgres` *(nome do serviço Docker)*
   - Port: `5432`
   - Database: `financeiro`
   - Username: `finance_user`
   - Password: `finance_pass_2024`

---

## Schema do Banco

### Tabelas

| Tabela            | Descrição                                      |
|-------------------|------------------------------------------------|
| `users`           | Usuários do sistema                            |
| `categories`      | Categorias de gastos (globais e por usuário)   |
| `payment_methods` | Formas de pagamento (globais e por usuário)    |
| `transactions`    | Transações: únicas, assinaturas e parcelamentos|

### Views

| View                  | Descrição                                               |
|-----------------------|---------------------------------------------------------|
| `monthly_summary`     | Gastos agrupados por mês, categoria e forma de pagamento|
| `user_balance_summary`| Resumo financeiro geral por usuário                     |

### Funções PL/pgSQL

#### `create_installments(...)`

Cria automaticamente N parcelas mensais com `installment_group_id` compartilhado.

```sql
SELECT create_installments(
    '00000000-0000-0000-0000-000000000001',  -- user_id
    'Televisão',                             -- descrição
    3200.00,                                 -- valor total
    8,                                       -- número de parcelas
    '2024-03-01',                            -- data da 1ª parcela
    NULL,                                    -- category_id (opcional)
    NULL                                     -- payment_method_id (opcional)
);
-- Retorna: UUID do installment_group_id
```

#### `get_monthly_totals(user_id, from_date, to_date)`

Retorna totais mensais em um intervalo de datas.

```sql
SELECT * FROM get_monthly_totals(
    '00000000-0000-0000-0000-000000000001',
    '2024-01-01',
    '2024-12-31'
);
```

---

## Consultas de Exemplo

```sql
-- Resumo mensal do usuário demo
SELECT month_label, category_name, total_amount, paid_amount
FROM monthly_summary
WHERE user_id = '00000000-0000-0000-0000-000000000001'
ORDER BY month, category_name;

-- Todas as parcelas de um grupo
SELECT description, amount, date, installment_number, installment_total, is_paid
FROM transactions
WHERE installment_group_id = '<UUID_DO_GRUPO>'
ORDER BY installment_number;

-- Assinaturas ativas do usuário demo
SELECT description, amount, due_date, is_paid
FROM transactions
WHERE user_id = '00000000-0000-0000-0000-000000000001'
  AND type = 'subscription'
ORDER BY due_date;

-- Gastos do mês corrente por categoria
SELECT c.name, SUM(t.amount) AS total
FROM transactions t
JOIN categories c ON t.category_id = c.id
WHERE t.user_id = '00000000-0000-0000-0000-000000000001'
  AND DATE_TRUNC('month', t.date) = DATE_TRUNC('month', CURRENT_DATE)
GROUP BY c.name
ORDER BY total DESC;
```

---

## Gerenciamento dos Containers

```bash
# Parar sem remover volumes (dados preservados)
docker compose stop

# Parar e remover containers (dados preservados nos volumes)
docker compose down

# Parar e remover TUDO, inclusive volumes (⚠️ apaga os dados)
docker compose down -v

# Reiniciar do zero (recria schema + seeds)
docker compose down -v && docker compose up -d

# Ver logs em tempo real
docker compose logs -f postgres
```

---

## Índices Criados

| Índice                              | Coluna(s)                        | Propósito                              |
|-------------------------------------|----------------------------------|----------------------------------------|
| `idx_transactions_user_id`          | `transactions(user_id)`          | Filtros por usuário                    |
| `idx_transactions_date`             | `transactions(date DESC)`        | Ordenação e filtros por data           |
| `idx_transactions_installment_group`| `transactions(installment_group_id)` | Busca de parcelas do mesmo grupo   |
| `idx_transactions_type`             | `transactions(type)`             | Filtros por tipo de transação          |
| `idx_transactions_user_date`        | `transactions(user_id, date)`    | Dashboard: usuário + período (composto)|
| `idx_categories_user_id`            | `categories(user_id)`            | Categorias do usuário                  |
| `idx_payment_methods_user_id`       | `payment_methods(user_id)`       | Formas de pagamento do usuário         |

---

## Usuário de Demonstração

| Campo  | Valor                        |
|--------|------------------------------|
| Email  | `demo@financeiro.local`      |
| Senha  | `demo1234`                   |
| UUID   | `00000000-0000-0000-0000-000000000001` |

> ⚠️ **Nunca use em produção.** Este usuário é apenas para testes locais.
> O hash armazenado é bcrypt com custo 12.

---

## Próximas Etapas

- **Parte 2** — API REST (Node.js/Fastify ou Python/FastAPI) com autenticação JWT
- **Parte 3** — Frontend React com Neo-Brutalismo consumindo a API

---

*Gerado para o projeto Painel Financeiro Pessoal · PostgreSQL 15 · Docker*
