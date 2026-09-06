import { query } from '../db/pool.js';

const toMonth = (d) => d.toISOString().slice(0, 7);
function prevMonthKey(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

async function monthFlows(userId, ym) {
  const [incR, depR, expR, physR, legalR] = await Promise.all([
    query(
      `SELECT COALESCE(SUM(amount),0) AS t FROM incomes
       WHERE user_id=$1 AND is_received=TRUE AND TO_CHAR(received_date,'YYYY-MM')=$2`,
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
  // Receitas do mês = só recebidas. Resgates do porquinho NÃO entram
  // (sairiam de receitas já contadas — contar de novo duplicaria).
  const receitas = Number(incR.rows[0].t);
  const gastos = Number(expR.rows[0].t);
  const aportes = Number(depR.rows[0].t);
  const dividas_fisicas = Number(physR.rows[0].t);
  const dividas_juridicas = Number(legalR.rows[0].t);
  const dividas = dividas_fisicas + dividas_juridicas;
  return { receitas, gastos, aportes, dividas, dividas_fisicas, dividas_juridicas, comprometido: gastos + aportes + dividas };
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

export async function carryoverTo(userId, startYm, endYmExclusive) {
  // Sobra acumulada de startYm (inclusive) até endYmExclusive (exclusive). Base 0.
  let ym = startYm;
  let acc = 0;
  let guard = 0;
  while (ym < endYmExclusive && guard++ < 120) {
    const f = await monthFlows(userId, ym);
    acc = acc + f.receitas - f.comprometido;
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m, 1);
    ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  return acc;
}

// ─────────────────────────────────────────────────────────────────────────────
// getSummary — dashboard principal
// ─────────────────────────────────────────────────────────────────────────────
export async function getSummary(userId, month) {
  const monthParam = month || new Date().toISOString().slice(0, 7);

  // 1. Total gasto no mês
  const totalResult = await query(
    `SELECT COALESCE(SUM(amount), 0) AS total
     FROM transactions
     WHERE user_id = $1 AND TO_CHAR(date,'YYYY-MM') = $2`,
    [userId, monthParam]
  );
  const total_spent = Number(totalResult.rows[0].total);

  // 2. Por categoria
  const byCatResult = await query(
    `SELECT
       c.id, c.name AS category, c.color, c.icon,
       SUM(t.amount) AS total
     FROM transactions t
     LEFT JOIN categories c ON t.category_id = c.id
     WHERE t.user_id = $1 AND TO_CHAR(t.date,'YYYY-MM') = $2
     GROUP BY c.id, c.name, c.color, c.icon
     ORDER BY total DESC`,
    [userId, monthParam]
  );
  const by_category = byCatResult.rows.map((r) => ({
    ...r,
    total: Number(r.total),
    percentage:
      total_spent > 0
        ? Math.round((Number(r.total) / total_spent) * 10000) / 100
        : 0,
  }));

  // 3. Por forma de pagamento
  const byPmResult = await query(
    `SELECT
       pm.id, pm.name AS payment_method, pm.type, pm.color,
       SUM(t.amount) AS total
     FROM transactions t
     LEFT JOIN payment_methods pm ON t.payment_method_id = pm.id
     WHERE t.user_id = $1 AND TO_CHAR(t.date,'YYYY-MM') = $2
     GROUP BY pm.id, pm.name, pm.type, pm.color
     ORDER BY total DESC`,
    [userId, monthParam]
  );
  const by_payment_method = byPmResult.rows.map((r) => ({
    ...r,
    total: Number(r.total),
  }));

  // 4. Assinaturas
  const subsResult = await query(
    `SELECT t.*, c.name AS category_name, pm.name AS payment_method_name
     FROM transactions t
     LEFT JOIN categories c ON t.category_id = c.id
     LEFT JOIN payment_methods pm ON t.payment_method_id = pm.id
     WHERE t.user_id = $1 AND t.type = 'subscription'
       AND TO_CHAR(t.date,'YYYY-MM') = $2
     ORDER BY t.amount DESC`,
    [userId, monthParam]
  );
  const subscriptions_list = subsResult.rows;
  const subscriptions_total = subscriptions_list.reduce(
    (s, r) => s + Number(r.amount),
    0
  );

  // 5. Parcelamentos ativos
  const installResult = await query(
    `SELECT
       installment_group_id,
       MIN(description) AS description,
       SUM(amount) AS total_amount,
       COUNT(*) AS total_parcelas,
       SUM(CASE WHEN NOT is_paid THEN 1 ELSE 0 END) AS remaining,
       MIN(CASE WHEN NOT is_paid THEN date END) AS next_due,
       SUM(CASE WHEN NOT is_paid THEN amount ELSE 0 END) AS remaining_amount
     FROM transactions
     WHERE user_id = $1
       AND type = 'installment'
       AND installment_group_id IS NOT NULL
     GROUP BY installment_group_id
     HAVING SUM(CASE WHEN NOT is_paid THEN 1 ELSE 0 END) > 0
     ORDER BY next_due`,
    [userId]
  );
  const active_installments = installResult.rows.map((r) => ({
    ...r,
    total_amount: Number(r.total_amount),
    remaining_amount: Number(r.remaining_amount),
    remaining: Number(r.remaining),
    total_parcelas: Number(r.total_parcelas),
  }));

  // 6. Tendência mensal (últimos 12 meses)
  const trendResult = await query(
    `SELECT
       TO_CHAR(DATE_TRUNC('month', date), 'YYYY-MM') AS month,
       SUM(amount) AS total
     FROM transactions
     WHERE user_id = $1
       AND date >= DATE_TRUNC('month', CURRENT_DATE) - INTERVAL '11 months'
     GROUP BY DATE_TRUNC('month', date)
     ORDER BY DATE_TRUNC('month', date)`,
    [userId]
  );
  const monthly_trend = trendResult.rows.map((r) => ({
    month: r.month,
    total: Number(r.total),
  }));

  // 7. Overview financeiro (savings + debts + incomes + net_worth)
  const [savingsR, physDebtR, legalDebtR, incomeR] = await Promise.all([
    // Total em porquinhos ativos
    query(
      `SELECT COALESCE(SUM(current_amount), 0) AS total
       FROM savings_goals
       WHERE user_id = $1 AND status = 'active'`,
      [userId]
    ),
    // Total dívidas físicas ativas
    query(
      `SELECT COALESCE(SUM(current_balance), 0) AS total
       FROM physical_debtors
       WHERE user_id = $1 AND status = 'active'`,
      [userId]
    ),
    // Total dívidas jurídicas ativas
    query(
      `SELECT COALESCE(SUM(outstanding_balance), 0) AS total
       FROM legal_debtors
       WHERE user_id = $1 AND status = 'active'`,
      [userId]
    ),
    // Receitas recebidas no mês
    query(
      `SELECT COALESCE(SUM(amount), 0) AS total
       FROM incomes
       WHERE user_id = $1
         AND is_received = TRUE
         AND TO_CHAR(received_date, 'YYYY-MM') = $2`,
      [userId, monthParam]
    ),
  ]);

  const total_saved_in_goals  = Number(savingsR.rows[0].total);
  const total_physical_debt   = Number(physDebtR.rows[0].total);
  const total_legal_debt      = Number(legalDebtR.rows[0].total);
  const monthly_income        = Number(incomeR.rows[0].total);
  const available_balance     = monthly_income - total_spent;
  const net_worth             = total_saved_in_goals - total_physical_debt - total_legal_debt;

  // 8. Alertas
  const [physAlertR, legalAlertR, goalsAlertR, physOverdueR] = await Promise.all([
    query(
      `SELECT COUNT(*) AS count FROM physical_debtors
       WHERE user_id = $1 AND status = 'active'
         AND due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days'`,
      [userId]
    ),
    query(
      `SELECT COUNT(*) AS count FROM legal_debtors
       WHERE user_id = $1 AND status = 'active'
         AND next_due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days'`,
      [userId]
    ),
    query(
      `SELECT COUNT(*) AS count FROM savings_goals
       WHERE user_id = $1 AND status = 'active'
         AND (current_amount::float / NULLIF(target_amount, 0)) >= 0.9`,
      [userId]
    ),
    query(
      `SELECT COUNT(*) AS count FROM physical_debtors
       WHERE user_id = $1 AND status = 'active'
         AND due_date < CURRENT_DATE`,
      [userId]
    ),
  ]);

  const alerts = {
    physical_debts_due_soon:  Number(physAlertR.rows[0].count),
    legal_debts_due_soon:     Number(legalAlertR.rows[0].count),
    goals_near_completion:    Number(goalsAlertR.rows[0].count),
    overdue_physical_debts:   Number(physOverdueR.rows[0].count),
  };

  // 9. Fluxo de caixa projetado — próximos 3 meses
  const cash_flow_projection = await Promise.all(
    [1, 2, 3].map(async (offset) => {
      const base   = new Date();
      const mDate  = new Date(base.getFullYear(), base.getMonth() + offset, 1);
      const mKey   = mDate.toISOString().slice(0, 7);
      const mStart = `${mKey}-01`;
      const mEnd   = new Date(mDate.getFullYear(), mDate.getMonth() + 1, 0)
                       .toISOString()
                       .slice(0, 10);

      const [cfIncR, cfExpR, cfDebtR] = await Promise.all([
        query(
          `SELECT COALESCE(SUM(amount), 0) AS total
           FROM incomes
           WHERE user_id = $1 AND is_received = FALSE
             AND expected_date BETWEEN $2 AND $3`,
          [userId, mStart, mEnd]
        ),
        query(
          `SELECT COALESCE(SUM(amount), 0) AS total
           FROM transactions
           WHERE user_id = $1 AND type IN ('subscription', 'installment')
             AND date BETWEEN $2 AND $3`,
          [userId, mStart, mEnd]
        ),
        query(
          `SELECT COALESCE(SUM(installment_amount), 0) AS total
           FROM legal_debtors
           WHERE user_id = $1 AND status = 'active'
             AND next_due_date BETWEEN $2 AND $3`,
          [userId, mStart, mEnd]
        ),
      ]);

      const inc  = Number(cfIncR.rows[0].total);
      const exp  = Number(cfExpR.rows[0].total);
      const debt = Number(cfDebtR.rows[0].total);

      return {
        month:             mKey,
        expected_income:   inc,
        expected_expenses: exp,
        debt_payments_due: debt,
        net_projection:    inc - exp - debt,
      };
    })
  );

  // ── Retorno final ──────────────────────────────────────────────────────────
  const firstYm = (await earliestMonth(userId)) || monthParam;
  const fromYm = firstYm < monthParam ? firstYm : monthParam;
  const sobra_anterior = fromYm < monthParam
    ? await carryoverTo(userId, fromYm, monthParam)
    : 0;
  const flows = await monthFlows(userId, monthParam);
  const travR = await query(
    `SELECT COALESCE(SUM(current_amount),0) AS t FROM savings_goals
     WHERE user_id=$1 AND status='active'`, [userId]);
  const receita_total = flows.receitas;
  const disponivel = sobra_anterior + receita_total - flows.comprometido;
  const disponivel_fixo = Number(travR.rows[0].t);
  const disponivel_total = disponivel + disponivel_fixo;
  // Parcelamentos lançados no mês (p/ o gráfico de saídas; fora do carryover).
  const parcR = await query(
    `SELECT COALESCE(SUM(amount),0) AS t FROM transactions
     WHERE user_id=$1 AND type='installment' AND TO_CHAR(date,'YYYY-MM')=$2`,
    [userId, monthParam]);
  const parcelamentos_mes = Number(parcR.rows[0].t);
  return {
    month:              monthParam,
    // Gastos
    total_spent,
    by_category,
    by_payment_method,
    subscriptions_total,
    subscriptions_list,
    active_installments,
    monthly_trend,
    // Overview financeiro
    available_balance,
    monthly_income,
    total_saved_in_goals,
    total_physical_debt,
    total_legal_debt,
    net_worth,
    // Projeção
    cash_flow_projection,
    // Alertas
    alerts,
    receita_total,
    sobra_anterior,
    disponivel,
    disponivel_fixo,
    disponivel_total,
    comprometido: flows.comprometido,
    dividas_pagas_mes: flows.dividas,
    dividas_fisicas_mes: flows.dividas_fisicas,
    dividas_juridicas_mes: flows.dividas_juridicas,
    parcelamentos_mes,
    aportes_mes: flows.aportes,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// getMonthlyVariation — série de N meses com variação percentual
// ─────────────────────────────────────────────────────────────────────────────
export async function getMonthlyVariation(userId, months = 12, until) {
  const untilMonth =
    until && /^\d{4}-\d{2}$/.test(until)
      ? until
      : new Date().toISOString().slice(0, 7);

  const n = Math.min(Math.max(Number(months) || 12, 1), 24);

  const result = await query(
    `WITH serie AS (
       SELECT TO_CHAR(gs, 'YYYY-MM') AS month
       FROM generate_series(
         DATE_TRUNC('month', TO_DATE($2, 'YYYY-MM')) - (($3 - 1) || ' months')::INTERVAL,
         DATE_TRUNC('month', TO_DATE($2, 'YYYY-MM')),
         '1 month'::INTERVAL
       ) AS gs
     ),
     agg AS (
       SELECT
         TO_CHAR(DATE_TRUNC('month', date), 'YYYY-MM') AS month,
         SUM(amount) AS total
       FROM transactions
       WHERE user_id = $1
         AND date >= DATE_TRUNC('month', TO_DATE($2, 'YYYY-MM')) - (($3 - 1) || ' months')::INTERVAL
         AND date <= (TO_DATE($2, 'YYYY-MM') + INTERVAL '1 month - 1 day')
       GROUP BY DATE_TRUNC('month', date)
     ),
     joined AS (
       SELECT
         s.month,
         COALESCE(a.total, 0) AS total
       FROM serie s
       LEFT JOIN agg a ON a.month = s.month
     )
     SELECT
       month,
       total,
       CASE
         WHEN LAG(total) OVER (ORDER BY month) = 0 THEN NULL
         ELSE ROUND(
           ((total - LAG(total) OVER (ORDER BY month))
            / LAG(total) OVER (ORDER BY month)) * 100,
           2
         )
       END AS variation
     FROM joined
     ORDER BY month`,
    [userId, untilMonth, n]
  );

  return result.rows.map((r) => ({
    month:     r.month,
    total:     Number(r.total),
    variation: r.variation !== null ? Number(r.variation) : null,
  }));
}