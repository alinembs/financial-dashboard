<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./frontend/public/icons/logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./frontend/public/icons/logo-black.svg" />
    <img src="./frontend/public/icons/icon.svg" alt="Lupa Finanças" width="96" height="96" />
  </picture>
</p>

<h1 align="center">Lupa Finanças</h1>

<p align="center">
  PWA 100% offline para controle financeiro pessoal com identidade Neobrutalism,<br />
  armazenamento local (IndexedDB) e cálculo de faturas por fechamento e vencimento.
</p>

---

## Recursos principais

- **100% offline no celular e no desktop:** sem servidor, sem login e sem dependência de internet após a primeira abertura (Service Worker gerado com Workbox).
- **Cartões de crédito e faturas reais:**
  - Cada cartão define **dia de fechamento**, **dia de vencimento** e limite opcional.
  - Compras feitas a partir do dia de fechamento entram automaticamente na próxima fatura.
  - Parcelas seguem fatura a fatura; faturas pagas são imutáveis; alterar o dia de fechamento recalcula apenas faturas em aberto.
  - No Dashboard e no saldo acumulado (*carryover*), gastos de cartão contam no **mês de vencimento da fatura**; Pix, débito e dinheiro contam na data da compra.
- **Gestão completa:** transações avulsas, parcelamentos, assinaturas mensais automáticas (+12 meses), receitas recorrentes, porquinhos (metas de poupança) e dívidas físicas/jurídicas.
- **Precisão financeira:** todos os cálculos rodam em **centavos inteiros** e datas no **horário local** (sem desvios de fuso UTC).
- **Backup e restauração JSON:** exportação e importação validadas com Zod em **Ajustes**, além de exportação de transações em CSV.
- **Design Neobrutalism mobile-first:** alternância entre **Dark Refinado** e **Claro / Papel**, barra inferior de 5 itens no celular e abertura animada com a logo B2.

## Stack

- **Frontend / PWA:** React 19, TypeScript, Vite 8, TanStack Router, TanStack Query, Tailwind CSS v4, Workbox
- **Dados locais:** IndexedDB via Dexie + validação Zod
- **Testes:** Vitest + `fake-indexeddb` (230 testes cobrindo regras de fatura, datas locais, centavos, repositórios, dashboard e adaptador local)

## Desenvolvimento local

```bash
cd frontend
bun install
bun run dev
```

### Testes e build de produção

```bash
cd frontend
bun x vitest run          # suíte de testes unitários e de integração
bun run build             # gera dist/client + sw.js (Workbox)
node scripts/check-pwa.mjs # valida manifest, ícones, _redirects, _headers e sw.js
```

## Deploy no Cloudflare Pages

1. Acesse o painel do **Cloudflare Pages** → **Create application** → **Connect to Git** e selecione este repositório.
2. Configure o build:
   - **Root directory:** `frontend`
   - **Build command:** `bun install --frozen-lockfile && bun run build`
   - **Build output directory:** `dist/client`
   - **Variáveis de ambiente:** nenhuma obrigatória (o app roda 100% offline no navegador).
3. Após o deploy, abra a URL HTTPS no celular e use **Adicionar à tela inicial** para instalar o PWA.

## Migração do banco Postgres legado (opcional)

As pastas `api/`, `db/` e `docker-compose.yml` são mantidas como referência da versão anterior em servidor. Para exportar dados de um container `financial_db` existente para o formato de backup JSON do PWA:

```bash
bun run scripts/export-postgres-backup.ts --out=backup-postgres.json
```

Depois importe o arquivo gerado em **Ajustes → Restaurar backup (JSON)** no aplicativo.

## Estrutura do repositório

```text
frontend/          # PWA offline (React + Dexie + Workbox) — raiz do Cloudflare Pages
scripts/           # Utilitários (exportação Postgres → backup JSON)
api/               # [Legado] API Node/Express anterior
db/                # [Legado] Migrations SQL do Postgres anterior
```

## Licença

Distribuído sob a licença MIT. Veja [LICENSE](./LICENSE) para mais detalhes.
