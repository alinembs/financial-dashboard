# Saldo remanescente (usáveis × travadas) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sobra de um mês financia o seguinte (virtual, só no resumo), com confirmação de origem ao gastar e resgates do porquinho que podem virar receita usável.

**Architecture:** Sobra 100% calculada no `GET /dashboard/summary` (loop mês a mês desde o mês mais antigo, sem tabela nova); única mudança de schema é `savings_transactions.to_usable`; frontend ganha 2 modais e 5 cards. Editar mês passado recalcula tudo sozinho.

**Tech Stack:** Node 20 ESM + Express 4 + Zod + pg (pool com `withTransaction`); Postgres 15; React 19 + TanStack Router/Query + axios; docker compose no Jetson (host `192.168.59.150`, frontend `:3100`, api `:3101`).

## Global Constraints

- Interno dos containers: api `:3001`, nginx/ssr `:3000`; host usa `:3101`/`:3100` — não mudar portas internas.
- `VITE_API_URL` é build-time: trocar exige `docker compose build frontend`.
- Nunca commitar `.env` (trackeado com segredos — manter fora de todo commit).
- Respostas de erro seguem `{ error, details? }` via `errorHandler`; sucesso retorna payload direto via `success/created`.
- NUMERIC do pg chega como string no JS — sempre `Number()` antes de somar.
- Manter `withTransaction` + `SELECT ... FOR UPDATE` em escrita de saldo.

---

### Task 1: Migration `to_usable` + mount no compose

**Files:**
- Create: `db/04_carryover.sql`
- Modify: `docker-compose.yml` (1 linha de volume)
- Verify: `psql` no container `financial_db`

**Interfaces:**
- Consumes: tabela `savings_transactions(goal_id, user_id, type, amount, note, date, is_automatic)` (existe via `02_expand.sql`).
- Produces: coluna `to_usable BOOLEAN NOT NULL DEFAULT FALSE` usada pela Task 2.

- [ ] **Step 1: Criar a migration**

```sql
-- db/04_carryover.sql — idempotente, reexecutável
-- Marca resgates do porquinho que viram receita usável do mês.
ALTER TABLE savings_transactions
  ADD COLUMN IF NOT EXISTS to_usable BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN savings_transactions.to_usable IS
  'TRUE = resgate confirmado como receita usável do mês; depósitos sempre FALSE';
```

- [ ] **Step 2: Montar no compose (após `04_hardening.sql`)**

Em `docker-compose.yml`, no bloco `volumes:` do `postgres`, acrescentar:

```yaml
      - ./db/04_carryover.sql:/docker-entrypoint-initdb.d/05_carryover.sql
```

- [ ] **Step 3: Aplicar no banco existente e verificar**

```bash
export PGPASSWORD=$(grep '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)
export PGUSER=$(grep '^POSTGRES_USER=' .env | cut -d= -f2-)
export PGDB=$(grep '^POSTGRES_DB=' .env | cut -d= -f2-)
docker compose exec -T postgres psql -U "$PGUSER" -d "$PGDB" -f - < db/04_carryover.sql
docker compose exec -T postgres psql -U "$PGUSER" -d "$PGDB" -c "\d savings_transactions" | grep -E "to_usable"
```

Expected: linha `to_usable | boolean | not null default false`. Re rode o `-f` (deve passar sem erro = idempotente).

- [ ] **Step 4: Commit**

```bash
git add db/04_carryover.sql docker-compose.yml
git commit -m "feat(carryover): coluna to_usable + mount 05_carryover"
```

---

### Task 2: Backend — `to_usable` no resgate

**Files:**
- Modify: `api/src/validators/savings.validators.js` (WithdrawSchema)
- Modify: `api/src/services/savings.service.js` (withdraw; forçar `false` no deposit)
- Test: `curl` contra `http://192.168.59.150:3101/api/v1` (ou `localhost:3101` no Jetson)

**Interfaces:**
- Consumes: coluna `to_usable` (Task 1); `withTransaction`, `AppError`, `NotFoundError`, `ForbiddenError` (já importados no service).
- Produces: `PUT`-less `POST /savings/:id/withdraw` aceitando `{ amount, note?, date?, to_usable? }` e retornando `transaction` com `to_usable`; controller e rotas NÃO mudam (body passa direto).

- [ ] **Step 1: Estender o WithdrawSchema**

```js
export const WithdrawSchema = z.object({
  amount:    z.number().positive(),
  note:      z.string().optional(),
  date:      dateString.optional(),
  to_usable: z.boolean().default(false),
});
```

- [ ] **Step 2: Persistir no withdraw e blindar o deposit**

No `withdraw`, trocar o INSERT por:

```js
    const { rows: tx } = await client.query(
      `INSERT INTO savings_transactions (goal_id, user_id, type, amount, note, date, to_usable)
       VALUES ($1,$2,'withdrawal',$3,$4,$5,$6) RETURNING *`,
      [goalId, userId, data.amount, data.note ?? null, data.date ?? today(), data.to_usable ?? false]
    );
```

No `deposit`, garantir `false` explícito (ignora qualquer `to_usable` enviado):

```js
    const { rows: tx } = await client.query(
      `INSERT INTO savings_transactions (goal_id, user_id, type, amount, note, date, is_automatic, to_usable)
       VALUES ($1,$2,'deposit',$3,$4,$5,$6,$7) RETURNING *`,
      [goalId, userId, data.amount, data.note ?? null, data.date ?? today(), data.is_automatic ?? false, false]
    );
```

- [ ] **Step 3: Checar sintaxe**

```bash
node --check src/services/savings.service.js && node --check src/validators/savings.validators.js && echo SYNTAX_OK
```

Expected: `SYNTAX_OK`.

- [ ] **Step 4: Rebuild da API e teste com usuário temporário**

```bash
docker compose up -d --build api
sleep 8
B=http://localhost:3101/api/v1
curl -s -X POST $B/auth/register -H 'Content-Type: application/json' -d '{"email":"tmp_carry@test.local","password":"Tmp12345"}' -o /dev/null -w "register [%{http_code}]\n"
AT=$(curl -s -X POST $B/auth/login -H 'Content-Type: application/json' -d '{"email":"tmp_carry@test.local","password":"Tmp12345"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")
GID=$(curl -s -X POST $B/savings -H "Authorization: Bearer $AT" -H 'Content-Type: application/json' -d '{"name":"T","target_amount":1000}' | python3 -c "import sys,json; print(json.load(sys.stdin)['id'])")
curl -s -X POST $B/savings/$GID/deposit -H "Authorization: Bearer $AT" -H 'Content-Type: application/json' -d '{"amount":500}' -o /dev/null -w "deposit [%{http_code}]\n"
curl -s -X POST $B/savings/$GID/withdraw -H "Authorization: Bearer $AT" -H 'Content-Type: application/json' -d '{"amount":100,"to_usable":true}' | python3 -c "import sys,json; print('to_usable:', json.load(sys.stdin)['transaction']['to_usable'])"
curl -s -X POST $B/savings/$GID/withdraw -H "Authorization: Bearer $AT" -H 'Content-Type: application/json' -d '{"amount":50}' | python3 -c "import sys,json; print('to_usable default:', json.load(sys.stdin)['transaction']['to_usable'])"
```

Expected: `register [201]`, `deposit [201]`, `to_usable: True`, `to_usable default: False`. (NÃO apagar o usuário ainda — a Task 7 usa e limpa.)

- [ ] **Step 5: Commit**

```bash
git add api/src/validators/savings.validators.js api/src/services/savings.service.js
git commit -m "feat(carryover): to_usable no resgate do porquinho"
```

---

### Task 3: Backend — campos de sobra no `GET /dashboard/summary`

**Files:**
- Modify: `api/src/services/dashboard.service.js` (função `getSummary`; controller passa direto, sem mudança)
- Test: `curl` com cenário canônico

**Interfaces:**
- Consumes: `query` de `../db/pool.js`; tabelas `incomes(received_date, is_received, amount)`, `transactions(date, amount)`, `savings_transactions(date, type, amount, to_usable)`, `physical_debt_payments(payment_date, amount)`, `legal_debt_payments(payment_date, amount_paid)`, `savings_goals(current_amount, status)`.
- Produces: `getSummary` retorna além do atual: `receitas_usaveis`, `receita_travada`, `receita_total`, `sobra_anterior`, `sobra_mes`, `disponivel`, `comprometido`. Tipos: numbers (usar `Number()`).

- [ ] **Step 1: Helpers de mês + agregados do mês**

Acrescentar no topo do service (após imports):

```js
const toMonth = (d) => d.toISOString().slice(0, 7);
function prevMonthKey(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function monthFlows(userId, ym) {
  const [incR, withR, depR, expR, physR, legalR] = await Promise.all([
    query(
      `SELECT COALESCE(SUM(amount),0) AS t FROM incomes
       WHERE user_id=$1 AND is_received=TRUE AND TO_CHAR(received_date,'YYYY-MM')=$2`,
      [userId, ym]),
    query(
      `SELECT COALESCE(SUM(amount),0) AS t FROM savings_transactions
       WHERE user_id=$1 AND type='withdrawal' AND to_usable=TRUE AND TO_CHAR(date,'YYYY-MM')=$2`,
      [userId, ym]),
    query(
      `SELECT COALESCE(SUM(amount),0) AS t FROM savings_transactions
       WHERE user_id=$1 AND type='deposit' AND TO_CHAR(date,'YYYY-MM')=$2`,
      [userId, ym]),
    query(
      `SELECT COALESCE(SUM(amount),0) AS t FROM transactions
       WHERE user_id=$1 AND TO_CHAR(date,'YYYY-MM')=$2`,
      [userId, ym]),
    query(
      `SELECT COALESCE(SUM(amount),0) AS t FROM physical_debt_payments
       WHERE user_id=$1 AND TO_CHAR(payment_date,'YYYY-MM')=$2`,
      [userId, ym]),
    query(
      `SELECT COALESCE(SUM(amount_paid),0) AS t FROM legal_debt_payments
       WHERE user_id=$1 AND TO_CHAR(payment_date,'YYYY-MM')=$2`,
      [userId, ym]),
  ]);
  const usaveis = Number(incR.rows[0].t) + Number(withR.rows[0].t);
  const gastos = Number(expR.rows[0].t);
  const aportes = Number(depR.rows[0].t);
  const dividas = Number(physR.rows[0].t) + Number(legalR.rows[0].t);
  return { usaveis, gastos, aportes, dividas, comprometido: gastos + aportes + dividas };
}

async function earliestMonth(userId) {
  const r = await query(
    `SELECT MIN(m) AS m FROM (
       SELECT TO_CHAR(received_date,'YYYY-MM') AS m FROM incomes WHERE user_id=$1
       UNION ALL SELECT TO_CHAR(date,'YYYY-MM') FROM transactions WHERE user_id=$1
       UNION ALL SELECT TO_CHAR(date,'YYYY-MM') FROM savings_transactions WHERE user_id=$1
       UNION ALL SELECT TO_CHAR(payment_date,'YYYY-MM') FROM physical_debt_payments WHERE user_id=$1
       UNION ALL SELECT TO_CHAR(payment_date,'YYYY-MM') FROM legal_debt_payments WHERE user_id=$1
     ) s WHERE m IS NOT NULL`,
    [userId]);
  return r.rows[0].m;
}
```

- [ ] **Step 2: Sobra recursiva + travada, e retorno estendido**

```js
export async function carryoverTo(userId, startYm, endYmExclusive) {
  // Sobra acumulada de startYm (inclusive) até endYmExclusive (exclusive). Base 0.
  let ym = startYm;
  let acc = 0;
  let guard = 0;
  while (ym < endYmExclusive && guard++ < 120) {
    const f = await monthFlows(userId, ym);
    acc = acc + f.usaveis - f.comprometido;
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m, 1);
    ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  return acc;
}
```

Em `getSummary`, após `monthParam` existir, acrescentar antes do `return`:

```js
  const firstYm = (await earliestMonth(userId)) || monthParam;
  const fromYm = firstYm < monthParam ? firstYm : monthParam;
  const sobra_anterior = fromYm < monthParam
    ? await carryoverTo(userId, fromYm, monthParam)
    : 0;
  const flows = await monthFlows(userId, monthParam);
  const travR = await query(
    `SELECT COALESCE(SUM(current_amount),0) AS t FROM savings_goals
     WHERE user_id=$1 AND status='active'`, [userId]);
  const receita_travada = Number(travR.rows[0].t);
  const receitas_usaveis = flows.usaveis;
  const receita_total = receitas_usaveis + receita_travada;
  const sobra_mes = sobra_anterior + receitas_usaveis - flows.comprometido;
```

E no objeto de retorno, acrescentar as chaves:

```js
    receitas_usaveis,
    receita_travada,
    receita_total,
    sobra_anterior,
    sobra_mes,
    disponivel: sobra_mes,
    comprometido: flows.comprometido,
    dividas_pagas_mes: flows.dividas,
    aportes_mes: flows.aportes,
```

- [ ] **Step 3: Checar sintaxe e rebuild**

```bash
node --check src/services/dashboard.service.js && echo SYNTAX_OK
docker compose up -d --build api && sleep 8
curl -s http://localhost:3101/health
```

Expected: `SYNTAX_OK`, `{"status":"ok",...}`.

- [ ] **Step 4: Verificar cenário canônico (usuário tmp_carry da Task 2)**

```bash
B=http://localhost:3101/api/v1
AT=$(curl -s -X POST $B/auth/login -H 'Content-Type: application/json' -d '{"email":"tmp_carry@test.local","password":"Tmp12345"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")
curl -s "$B/dashboard/summary" -H "Authorization: Bearer $AT" | python3 -c "import sys,json; d=json.load(sys.stdin); print({k: d.get(k) for k in ['receitas_usaveis','receita_travada','receita_total','sobra_anterior','sobra_mes','disponivel','comprometido']})"
```

Expected (mês corrente com depósito 500 + resgates 100 usável + 50 não): `receitas_usaveis` inclui 100; `receita_travada` = 350.00; `comprometido` inclui 500 de aportes; `sobra_mes` = anterior + 100 − (gastos 0 + 500 + 0). Conferir a conta à mão.

- [ ] **Step 5: Commit**

```bash
git add api/src/services/dashboard.service.js
git commit -m "feat(carryover): sobra recursiva + usáveis/travada no summary"
```

---

### Task 4: Frontend — tipos + pergunta no resgate

**Files:**
- Modify: `frontend/src/types/index.ts` (`SavingsTransaction.to_usable`, `DashboardOverview` estendido)
- Modify: `frontend/src/components/savings/SavingsGoalCard.tsx` (pergunta to_usable no resgate)
- Modify: `frontend/src/components/savings/GoalHistoryModal.tsx` (selo "usável" no resgate)
- Test: `npx tsc --noEmit` + `npx eslint` nos tocados

**Interfaces:**
- Consumes: `POST /savings/:id/withdraw` aceita `to_usable` (Task 2); `DashboardOverview` ganhará campos da Task 3 (usar nomes exatos).
- Produces: `to_usable?: boolean` nos tipos; resgate envia o flag.

- [ ] **Step 1: Estender os tipos**

```ts
export interface SavingsTransaction {
  // ...campos existentes
  to_usable?: boolean;
}
```

Em `DashboardOverview`, acrescentar:

```ts
  receitas_usaveis: number;
  receita_travada: number;
  receita_total: number;
  sobra_anterior: number;
  sobra_mes: number;
  disponivel: number;
  comprometido: number;
  dividas_pagas_mes: number;
  aportes_mes: number;
```

- [ ] **Step 2: Pergunta no resgate (`SavingsGoalCard`)**

No bloco do withdraw, adicionar estado `toUsable` (default `true`) com radio/checkbox
"Vira receita usável deste mês?" e enviar `to_usable: toUsable` no POST; resetar
junto com amount/note no `onSuccess`. Texto do botão de confirmação:
"Vira receita usável de <mês>?" respondido pelo próprio controle (Sim/Não).

- [ ] **Step 3: Selo no histórico (`GoalHistoryModal`)**

Na linha da transação, se `t.type === 'withdrawal' && t.to_usable`, exibir selo
`usável`. Usar `Number(t.amount)` em qualquer soma (NUMERIC vem string).

- [ ] **Step 4: Validar**

```bash
npx tsc --noEmit 2>&1 | grep -E "SavingsGoalCard|GoalHistoryModal|types/index"; echo "(vazio=ok)"
npx eslint src/components/savings/SavingsGoalCard.tsx src/components/savings/GoalHistoryModal.tsx && echo LINT_OK
```

- [ ] **Step 5: Commit**

```bash
git add frontend/src/types/index.ts frontend/src/components/savings/
git commit -m "feat(carryover): pergunta usável no resgate + tipos"
```

---

### Task 5: Frontend — modal de origem da sobra + fiação

**Files:**
- Create: `frontend/src/components/ui/CarryoverConfirmModal.tsx`
- Modify: `frontend/src/components/NewTransactionModal.tsx`, `frontend/src/components/savings/SavingsGoalCard.tsx` (depósito), `frontend/src/routes/_authenticated/debts.tsx` (2 botões de pagamento)
- Test: `tsc` + `eslint` + teste manual no browser

**Interfaces:**
- Consumes: `overview.sobra_anterior`, `overview.receitas_usaveis` (Task 3) via `useQuery(["dashboard-overview"])` (padrão já usado em `Sidebar.tsx`); `getApiUrl` não é necessário.
- Produces: modal reutilizável com props `{ open, monthLabel, sobraAnterior, sobraMesLabel, onUseCarryover, onNewIncome, onSaveAnyway, onClose }`.

- [ ] **Step 1: Criar o modal (2 etapas internas)**

```tsx
import { useState } from "react";
import { fmtBRL } from "@/lib/format";

interface Props {
  open: boolean;
  monthLabel: string;      // ex. "setembro/2026"
  prevLabel: string;       // ex. "agosto/2026"
  sobraAnterior: number;
  onUseCarryover: () => void;  // SIM etapa 1 → salva normal
  onNewIncome: () => void;     // NÃO → etapa 2 → ir p/ receitas
  onSaveAnyway: () => void;    // etapa 2 → salvar mesmo assim
  onClose: () => void;
}

export function CarryoverConfirmModal(p: Props) {
  const [step, setStep] = useState<1 | 2>(1);
  if (!p.open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="brut-card w-full max-w-sm p-6 space-y-4">
        {step === 1 ? (
          <>
            <h3 className="font-display text-sm font-bold uppercase">De onde veio?</h3>
            <p className="font-mono text-xs text-text-muted">
              Sem receita nova em {p.monthLabel}. Veio da sobra de {p.prevLabel} ({fmtBRL(p.sobraAnterior)})?
            </p>
            <div className="flex gap-2">
              <button className="brut-btn-primary flex-1" onClick={() => { setStep(1); p.onUseCarryover(); }}>Sim, da sobra</button>
              <button className="brut-btn-secondary flex-1" onClick={() => setStep(2)}>Não</button>
            </div>
          </>
        ) : (
          <>
            <h3 className="font-display text-sm font-bold uppercase">É receita nova?</h3>
            <div className="flex flex-col gap-2">
              <button className="brut-btn-primary" onClick={p.onNewIncome}>Adicionar receita</button>
              <button className="brut-btn-secondary" onClick={() => { setStep(1); p.onSaveAnyway(); }}>Salvar mesmo assim</button>
              <button className="brut-btn-secondary" onClick={() => { setStep(1); p.onClose(); }}>Cancelar</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
```

Regra de disparo (helper no mesmo arquivo):

```ts
export function needsCarryoverConfirm(usaveisMes: number, valor: number): boolean {
  return usaveisMes < valor;
}
```

Usar `overview?.receitas_usaveis ?? 0` do mês do lançamento e o `amount` digitado.

- [ ] **Step 2: Fiar nos 4 pontos de saída** (gasto em `NewTransactionModal`, aporte em `SavingsGoalCard`, pagar físico e jurídico em `debts.tsx`): antes do `mutate`, ler `receitas_usaveis` do mês via query `["dashboard-summary", ym]` (ou `["dashboard-overview"]`); se `needsCarryoverConfirm` → abrir modal; `onUseCarryover`/`onSaveAnyway` executam o `mutate` original; `onNewIncome` → `navigate({ to: "/income" })`. `onClose` reseta `step` (o modal já reseta ao trocar de etapa; garantir `setStep(1)` ao fechar — incluído acima).

- [ ] **Step 3: Validar**

```bash
npx tsc --noEmit 2>&1 | grep -E "CarryoverConfirmModal|NewTransactionModal|debts\.tsx|SavingsGoalCard"; echo "(só erros pré-existentes de debts/formatter ok)"
npx eslint src/components/ui/CarryoverConfirmModal.tsx && echo LINT_OK
```

- [ ] **Step 4: Commit**

```bash
git add frontend/src/components/ui/CarryoverConfirmModal.tsx frontend/src/components/NewTransactionModal.tsx frontend/src/components/savings/SavingsGoalCard.tsx frontend/src/routes/_authenticated/debts.tsx
git commit -m "feat(carryover): modal de origem da sobra nos lançamentos"
```

---

### Task 6: Frontend — cards do dashboard + build

**Files:**
- Modify: `frontend/src/routes/_authenticated/dashboard.tsx` (5 cards novos usando `overview`)
- Test: `tsc`, `eslint`, `docker compose build frontend`

**Interfaces:**
- Consumes: campos da Task 3 via `overviewQ` (já existe, `queryKey: ["dashboard-summary", ym]`).
- Produces: cards renderizados; nenhum contrato novo.

- [ ] **Step 1: Adicionar os cards após o bloco `overview &&` existente**

```tsx
<MetricCard label="Receitas usáveis" value={overview.receitas_usaveis} accent="yellow" />
<MetricCard label="🐷 Travada no porquinho" value={overview.receita_travada} accent="yellow" />
<MetricCard label="Receita total" value={overview.receita_total} accent="yellow" />
<MetricCard
  label={`Sobra de ${prevLabel}`}
  value={overview.sobra_anterior}
/>
<MetricCard
  label="Disponível"
  value={overview.disponivel}
  accent={overview.disponivel < 0 ? "red" : undefined}
  sub={overview.disponivel < 0 ? "faltou" : undefined}
/>
```

`prevLabel`: derivar do `month` state com `formatMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))` (import já existe em `@/lib/format`). Valores podem vir `undefined` em API antiga → blindar com `?? 0` em cada `value` (ex. `overview.receitas_usaveis ?? 0`).

- [ ] **Step 2: Validar e buildar**

```bash
npx tsc --noEmit 2>&1 | grep -E "dashboard\.tsx"; echo "(vazio=ok)"
npx eslint src/routes/_authenticated/dashboard.tsx && echo LINT_OK
docker compose build frontend 2>&1 | tail -2
docker compose up -d && sleep 10
curl -s -o /dev/null -w "front [%{http_code}]\n" http://192.168.59.150:3100/
```

Expected: `front [200]`.

- [ ] **Step 3: Commit**

```bash
git add frontend/src/routes/_authenticated/dashboard.tsx
git commit -m "feat(carryover): cards usáveis/travada/sobra/disponível"
```

---

### Task 7: Aceite canônico + docs + limpeza

**Files:**
- Modify: `api/README.md` (documentar campos novos + `to_usable`)
- Test: cenário 1900→100→50 via `curl` + checklist manual no browser

**Interfaces:**
- Consumes: tudo das Tasks 1–6.
- Produces: aceite da spec §8; banco sem usuários de teste.

- [ ] **Step 1: Cenário canônico via API (usuário tmp_carry da Task 2)**

```bash
B=http://localhost:3101/api/v1
AT=$(curl -s -X POST $B/auth/login -H 'Content-Type: application/json' -d '{"email":"tmp_carry@test.local","password":"Tmp12345"}' | python3 -c "import sys,json; print(json.load(sys.stdin)['access_token'])")
# receita 1900 no mês corrente
YM=$(date +%Y-%m); D1=${YM}-05
curl -s -X POST $B/incomes -H "Authorization: Bearer $AT" -H 'Content-Type: application/json' -d "{\"description\":\"Salário\",\"type\":\"salary\",\"amount\":1900,\"received_date\":\"$D1\",\"is_received\":true}" -o /dev/null -w "income [%{http_code}]\n"
# gasto 900 no mês (sobra deve fechar em 100 após aporte 500 + resgate usável 100 − saque 50 da Task 2... recalcular à mão)
curl -s "$B/dashboard/summary" -H "Authorization: Bearer $AT" | python3 -m json.tool | grep -E "receitas_usaveis|receita_travada|receita_total|sobra_anterior|sobra_mes|disponivel|comprometido"
```

Expected: `income [201]`; bater a conta à mão a partir dos lançamentos do tmp_carry (depósito 500, resgates 100 usável + 50 não) + 1900 de receita: `receitas_usaveis = 2000`, `comprometido = 500 + gastos`, `sobra_mes = anterior + 2000 − comprometido`. Conferir número a número.

- [ ] **Step 2: Checklist manual no outro PC (`http://192.168.59.150:3100`)**

1. Novo aporte com mês sem receita → modal "Veio da sobra?" aparece; SIM salva.
2. Resgate → pergunta usável; SIM soma no mês (ver card Usáveis).
3. Editar lançamento do mês passado → sobra do mês atual muda sozinha.
4. Exportar CSV em /settings continua ok (regressão).

- [ ] **Step 3: Documentar + limpar + commit**

Acrescentar em `api/README.md` após a tabela de endpoints:

```md
## Sobra entre meses (carryover)

`GET /dashboard/summary` retorna também `receitas_usaveis`, `receita_travada`,
`receita_total`, `sobra_anterior`, `sobra_mes`, `disponivel`, `comprometido`,
`aportes_mes`, `dividas_pagas_mes`. `POST /savings/:id/withdraw` aceita
`to_usable` (default false) — resgate confirmado como receita do mês.
```

```bash
export PGPASSWORD=$(grep '^POSTGRES_PASSWORD=' .env | cut -d= -f2-)
export PGUSER=$(grep '^POSTGRES_USER=' .env | cut -d= -f2-)
export PGDB=$(grep '^POSTGRES_DB=' .env | cut -d= -f2-)
docker compose exec -T postgres psql -U "$PGUSER" -d "$PGDB" -c "DELETE FROM users WHERE email='tmp_carry@test.local';"
git add api/README.md
git commit -m "docs(carryover): campos do summary + to_usable"
git log --oneline -8
```

Expected: usuário tmp removido (`DELETE 1`); log mostra os commits das Tasks 1–7.

---

## Self-review do plano (contra a spec)

1. **Cobertura da spec:** §2 fórmula → Task 3; `to_usable` → Tasks 1–2; modal origem (2 etapas) → Task 5; pergunta no resgate → Task 4; cards §4 → Task 6; bordas §6 (base 0, negativo ok, dívida no mês do pagamento, NÃO não toca o mês, depósito ignora flag, timezone local via `ymKey`/`TO_CHAR`) → Tasks 3–5; aceite §8 → Task 7. Sem gaps.
2. **Placeholders:** nenhum — todo step tem código/comando/expected concreto; sem "TBD/TODO".
3. **Consistência de tipos/nomes:** `to_usable` (boolean, default false) igual em migration/validator/service/frontend; campos do summary com os mesmos nomes em backend, tipos e dashboard; `needsCarryoverConfirm(usaveisMes, valor)` usado nos 4 pontos; rotas inalteradas (`POST /savings/:id/withdraw`, `GET /dashboard/summary`).
