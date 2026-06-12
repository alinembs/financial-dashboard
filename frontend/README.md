# Finanças Brutais — Frontend

SPA Neo-Brutalista para controle financeiro pessoal.

## Stack

- React 19 + TypeScript + Vite (TanStack Start)
- TanStack Router (file-based) e TanStack Query
- Recharts (gráficos)
- Tailwind CSS v4 (design tokens neo-brutalistas)
- Axios com interceptor JWT
- Docker + Nginx para produção

## Desenvolvimento

```bash
cp .env.example .env       # ajuste VITE_API_URL para sua API
bun install
bun run dev
```

App em `http://localhost:8080`.

## Build de produção

```bash
bun run build              # gera dist/ estático
```

## Docker

```bash
docker compose up --build
```

Servido em `http://localhost:80` por Nginx, com SPA fallback configurado.
Variável `VITE_API_URL` é injetada no build (build-arg).

## Estrutura

```
src/
  components/      # Header, MetricCard, charts, listas, modal
  routes/          # file-based routing (login, register, _authenticated/*)
  lib/             # api (axios), format
  types/           # tipos de domínio
```

## Endpoints esperados (API externa)

- `POST /auth/login`, `POST /auth/register` → `{ token, user }`
- `GET /transactions?month=YYYY-MM` · `POST /transactions` · `DELETE /transactions/:id`
- `DELETE /transactions/installment-group/:id`
- `GET /installments?month=YYYY-MM`
- `GET /categories` · `POST` · `PUT /:id` · `DELETE /:id`
- `GET /payment-methods` · `POST` · `PUT /:id` · `DELETE /:id`
- `GET /dashboard/monthly-variation?months=12&until=YYYY-MM` → `[{ month, total }]`

JWT é enviado no header `Authorization: Bearer <token>`. Respostas `401`
limpam o token e redirecionam para `/login`.
