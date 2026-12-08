# Lupa Finanças — Frontend (PWA Offline)

SPA estática e PWA 100% offline com identidade Neobrutalism (temas **Dark Refinado** e **Claro / Papel**).

## Stack

- React 19 + TypeScript + Vite 8 + TanStack Router / Query
- Tailwind CSS v4 (tokens dual-theme em `src/styles.css`)
- Dexie (IndexedDB) + Zod (validação de backup e entradas)
- Workbox (`scripts/build-sw.mjs` + `scripts/check-pwa.mjs`)
- Vitest + `fake-indexeddb`

## Comandos

```bash
bun install
bun run dev                # servidor de desenvolvimento
bun x vitest run           # 230 testes automatizados
bun run build              # gera dist/client (SPA estático + sw.js)
node scripts/check-pwa.mjs # verifica todos os artefatos obrigatórios do PWA
```

## Deploy no Cloudflare Pages

- **Root directory:** `frontend`
- **Build command:** `bun install --frozen-lockfile && bun run build`
- **Build output directory:** `dist/client`

`public/_redirects` (fallback SPA para `/index.html`) e `public/_headers` (`Cache-Control: no-cache` para `index.html`, `sw.js` e `manifest.webmanifest`, e cache imutável para `/assets/*`) são copiados automaticamente para `dist/client`.

## Estrutura

```text
src/
  domain/          # Regras puras: datas locais, centavos e ciclo de fatura (closing/due)
  data/            # Banco Dexie, tipos, backup JSON validado e repositórios locais
  lib/             # Adaptador local (api.ts / localAdapter.ts), tema e formatação
  components/      # Header, Sidebar, BrandLogo, LaunchSplash, gráficos e modais
  routes/          # File-based routing (dashboard, invoices, income, debts, savings, categories, settings)
```
