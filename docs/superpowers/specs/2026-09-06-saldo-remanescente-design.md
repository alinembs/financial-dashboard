# Spec — Saldo remanescente entre meses (receitas usáveis × travadas)

Data: 2026-09-06 · Status: aprovada pelo usuário · Origem: sessão de brainstorming

## 1. Contexto e objetivo

O dashboard hoje trata cada mês isoladamente: receitas, gastos, aportes e dívidas
não carregam saldo de um mês para o outro. Objetivo: o que sobra do mês A financia
o mês B, com confirmação do usuário na hora de gastar, e distinção entre dinheiro
livre e dinheiro guardado no porquinho.

Decisões travadas com o usuário: confirmar origem SEMPRE (todo gasto em mês sem
receita nova), sobra SÓ no resumo (número virtual, sem lançamento), mês passado
editável com recálculo automático.

## 2. Conceitos

- **Receita usável**: receitas da página de Receitas com `is_received = TRUE`
  (pela `received_date`) + resgates do porquinho confirmados como usáveis.
- **Receita travada**: soma de `current_amount` dos porquinhos ativos.
  Aporte move usável → travada. Resgate confirmado move travada → usável.
- **Receita total** = usáveis (acumulado no período) + travada atual.
- **Sobra do mês** (virtual, só no resumo):
  `sobra(M) = usáveis(M) − gastos(M) − aportes(M) − dívidas_pagas(M) + sobra(M−1)`
  onde `dívidas_pagas(M)` soma pagamentos físicos + jurídicos com `payment_date`
  no mês. Pode negativar (exibe "faltou R$ X").

Exemplo canônico: receita 1900 − aporte 500 → 1400; − dívida pessoa 250
(750→500) → 1150; − gastos do mês → sobra 100. Mês B sem receita: gasto de 50
confirmado contra a sobra → sobra vai a 50.

## 3. Dados

- Migration `db/04_carryover.sql` (idempotente, reexecutável):
  `ALTER TABLE savings_transactions ADD COLUMN IF NOT EXISTS to_usable BOOLEAN NOT NULL DEFAULT FALSE`
  (só tem efeito em `type = 'withdrawal'`; depósitos sempre contam como saída
  do usável, sem flag).
- Nenhuma tabela nova. Sobra é 100% calculada (recursão por meses com dados,
  base 0 no mês mais antigo). Editar mês passado recalcula tudo sem migração.
- Montar como `/docker-entrypoint-initdb.d/05_carryover.sql` no compose
  (após `04_hardening.sql`) + documentar `psql -f` para bancos existentes.

## 4. Backend (`api/`)

- `GET /dashboard/summary?month=YYYY-MM`: incluir
  `receitas_usaveis`, `receita_travada`, `receita_total`, `sobra_anterior`,
  `sobra_mes`, `disponivel` (= `sobra_mes`), `comprometido`
  (gastos + aportes + dívidas pagas). Reaproveitar queries existentes;
  sobra acumulada via CTE recursiva ou loop em JS a partir do mês mais antigo
  com dados (volume pessoal: loop simples é suficiente).
- `POST /savings/:id/withdraw`: aceitar `to_usable?: boolean` (default false),
  validar com Zod, persistir na coluna nova. Resposta inclui o flag.
- `POST /savings/:id/deposit`: sem mudança de contrato.
- Manter validação de ownership e transações (`withTransaction`) já existentes.

## 5. Frontend (`frontend/`)

- Modal de confirmação de origem (componente novo, ex. `CarryoverConfirmModal`):
  dispara ao salvar gasto/aporte/pagamento de dívida quando o mês não tem
  receita recebida que cubra o valor. Texto: "Veio da sobra de <mês> (R$ X)?"
  [Sim, usar sobra] [Não]. NÃO → segunda pergunta "É receita nova?"
  [Adicionar receita] [Salvar mesmo assim].
- Modal de resgate (em `SavingsGoalCard`): "Vira receita usável de <mês>?"
  [Sim, soma no mês] [Não, só sai do porquinho] → envia `to_usable`.
- Dashboard: cards novos (Usáveis no mês, Travada, Total, Sobra anterior,
  Disponível). Histórico do porquinho indica resgates usáveis (ex. selo).
- Tipos em `src/types/index.ts`: `to_usable` em `SavingsTransaction`;
  estender `DashboardOverview` com os campos novos.

## 6. Regras de borda

- Sobra anterior a qualquer dado = 0. Sobra negativa permitida e exibida.
- Dívida paga conta como comprometido no mês do `payment_date`.
- Resgate NÃO-confirmado reduz só a travada, não toca o mês.
- Depósito sempre reduz o usável do mês da `date` do lançamento.
- `to_usable` em depósito é ignorado (forçar false no service).
- Timezone: meses por `YYYY-MM` da data local (padrão já usado em `ymKey`).

## 7. Fora de escopo (não fazer)

- Travar/fechar mês (meses seguem editáveis).
- Lançamento físico da sobra (sem linha "Sobra de A" nas listas).
- Parcelar a pergunta por item do mês (uma confirmação por lançamento basta).
- Juros/rendimento do porquinho.

## 8. Aceite

1. Fluxo do exemplo canônico bate os números (1900→100→50) via API.
2. Resgate com SIM soma no usável do mês; com NÃO, não soma.
3. Editar lançamento do mês A recalcula sobra de B sem ação manual.
4. `tsc --noEmit` sem erros novos; `node --check` nos JS novos/alterados.
5. Teste manual no outro PC (`.150:3100`) do modal de origem e do resgate.

## 9. Self-review da spec (2026-09-06)

- Placeholders: nenhum (todos os campos, rotas e arquivos nomeados).
- Consistência: "só no resumo" × "sem linha lançada" alinhados; `to_usable`
  default false alinhado com "perguntar ao retirar" (NÃO = false).
- Escopo: cabe num plano único (1 migration + 3 endpoints toques + 1 rota
  summary + 2 modais + cards). Sem decomposição necessária.
- Ambiguidade resolvida: base da recursão (0 no mês mais antigo), negativo
  permitido, depósito ignora `to_usable`, timezone local.
