# LUPA Finanças — Frontend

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
bun run build              # gera dist/client (SPA estático + service worker)
```

O `vite build` gera a shell pré-renderizada em `dist/client/index.html`; em
seguida `scripts/build-sw.mjs` gera `dist/client/sw.js` com Workbox sobre a
árvore final (precache de `index.html`, assets com hash, manifest e ícones).
Isso precisa acontecer depois do build porque o preset do TanStack Start escreve
`index.html` no fim do prerender. `scripts/check-pwa.mjs` valida o artefato
(arquivos obrigatórios, precache completo e registro do worker na shell).

## Deploy no Cloudflare Pages

- Diretório raiz do projeto: `frontend`
- Build command: `bun install && bun run build`
- Output directory: `dist/client`

`_redirects` (fallback SPA para `/index.html`) e `_headers` (sem cache para
`index.html`, `sw.js` e `manifest.webmanifest`) vêm de `public/`. `VITE_API_URL`
ainda é usada no build para apontar para a API externa, até a troca para o banco
local.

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
