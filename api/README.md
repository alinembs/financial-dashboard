# 💰 Painel Financeiro — API REST

Node.js + Express · JWT · PostgreSQL · Docker

## Setup rápido

```bash
# Na raiz do projeto (financial-dashboard/)
cp .env.example .env      # Edite JWT_SECRET e JWT_REFRESH_SECRET

docker compose up -d      # Sobe postgres + api + pgadmin
docker compose ps         # Aguarde "healthy" em ambos
```

## Endpoints

Base URL: `http://localhost:3101/api/v1`

| Método | Rota | Auth | Descrição |
|--------|------|------|-----------|
| POST | `/auth/register` | ❌ | Criar conta |
| POST | `/auth/login` | ❌ | Login → tokens |
| POST | `/auth/refresh` | ❌ | Renovar access_token |
| POST | `/auth/logout` | ❌ | Invalidar refresh_token |
| GET | `/auth/me` | ✅ | Perfil do usuário autenticado |
| PUT | `/auth/password` | ✅ | Trocar senha (revoga outras sessões) |
| GET | `/categories` | ✅ | Listar categorias |
| POST | `/categories` | ✅ | Criar categoria |
| PUT | `/categories/:id` | ✅ | Editar categoria |
| DELETE | `/categories/:id` | ✅ | Excluir categoria |
| GET | `/payment-methods` | ✅ | Listar formas de pagamento |
| POST | `/payment-methods` | ✅ | Criar forma de pagamento |
| PUT | `/payment-methods/:id` | ✅ | Editar |
| DELETE | `/payment-methods/:id` | ✅ | Excluir |
| GET | `/transactions` | ✅ | Listar com filtros |
| POST | `/transactions` | ✅ | Criar (chama PL/pgSQL para parcelamentos) |
| PUT | `/transactions/:id` | ✅ | Editar |
| DELETE | `/transactions/:id` | ✅ | Excluir |
| DELETE | `/transactions/group/:id` | ✅ | Excluir grupo de parcelas |
| GET | `/dashboard/summary` | ✅ | Resumo financeiro do mês |

## Sobra entre meses (carryover)

`GET /dashboard/summary` retorna também `receita_total` (só recebidas do mês),
`sobra_anterior`, `disponivel` (= sobra anterior + receita do mês − gastos,
aportes e dívidas pagas), `disponivel_fixo` (travado nos porquinhos ativos),
`disponivel_total` (= disponivel + fixo), `comprometido`, `aportes_mes`,
`dividas_pagas_mes`, `dividas_fisicas_mes`, `dividas_juridicas_mes`,
`parcelamentos_mes` (p/ o gráfico de saídas do mês). `POST /savings/:id/withdraw`
aceita `to_usable` (default false, só informativo — resgates NÃO entram na
receita do mês).

## Fluxo de autenticação

> **Rate limits:** global `300 req / 15min` por IP; rotas `/auth/*` limitadas a
> `20 req / 15min` por IP (resposta `429 { "error": "..." }` + headers
> `RateLimit-*`). Em caso de `429`, aguarde o `RateLimit-Reset` antes de retentar.

```bash
# 1. Login
curl -X POST http://localhost:3101/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@financeiro.local","password":"demo1234"}'

# Response → salve access_token e refresh_token

# 2. Usar endpoint protegido
curl http://localhost:3101/api/v1/dashboard/summary?month=2026-06 \
  -H "Authorization: Bearer <access_token>"
```

## Variáveis de filtro em /transactions

| Query param | Exemplo | Descrição |
|---|---|---|
| `month` | `2026-06` | Filtra por mês YYYY-MM |
| `type` | `subscription` | single / subscription / installment |
| `category_id` | `uuid` | UUID da categoria |
| `payment_method_id` | `uuid` | UUID da forma de pagamento |