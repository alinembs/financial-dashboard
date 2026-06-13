import { query } from '../db/pool.js';

export async function getSummary(userId, month) {
  const monthParam = month || new Date().toISOString().slice(0, 7);

  const totalResult = await query(
    `SELECT COALESCE(SUM(amount), 0) AS total
     FROM transactions
     WHERE user_id = $1 AND TO_CHAR(date,'YYYY-MM') = $2`,
    [userId, monthParam]
  );
  const total_spent = Number(totalResult.rows[0].total);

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
    percentage: total_spent > 0 ? Math.round((Number(r.total) / total_spent) * 10000) / 100 : 0,
  }));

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
    ...r, total: Number(r.total),
  }));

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
  const subscriptions_total = subscriptions_list.reduce((s, r) => s + Number(r.amount), 0);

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
    month: r.month, total: Number(r.total),
  }));

  return {
    month: monthParam,
    total_spent,
    by_category,
    by_payment_method,
    subscriptions_total,
    subscriptions_list,
    active_installments,
    monthly_trend,
  };
}

/**
 * Retorna a série de N meses com total gasto e variação percentual em relação
 * ao mês anterior. Meses sem transações aparecem com total = 0.
 *
 * @param {string} userId
 * @param {number} months  - quantos meses retornar (padrão 12, máx 24)
 * @param {string} until   - mês final no formato 'YYYY-MM' (padrão: mês atual)
 * @returns {Array<{ month: string, total: number, variation: number|null }>}
 */
export async function getMonthlyVariation(userId, months = 12, until) {
  // Valida e normaliza `until`
  const untilMonth = until && /^\d{4}-\d{2}$/.test(until)
    ? until
    : new Date().toISOString().slice(0, 7);

  // Clamp months: 1–24
  const n = Math.min(Math.max(Number(months) || 12, 1), 24);

  // Gera série de meses via generate_series para garantir zeros
  // e já faz o LEFT JOIN com as transações do usuário.
  // A coluna `variation` é calculada com LAG() sobre a série ordenada.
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
    month: r.month,
    total: Number(r.total),
    // variation = null no primeiro mês ou quando o mês anterior era zero
    variation: r.variation !== null ? Number(r.variation) : null,
  }));
}
