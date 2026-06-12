import { query } from '../db/pool.js';

export async function getSummary(userId, month) {
  // month = 'YYYY-MM' ou mês corrente
  const monthParam = month || new Date().toISOString().slice(0, 7);

  // Total gasto no mês
  const totalResult = await query(
    `SELECT COALESCE(SUM(amount), 0) AS total
     FROM transactions
     WHERE user_id = $1 AND TO_CHAR(date,'YYYY-MM') = $2`,
    [userId, monthParam]
  );
  const total_spent = Number(totalResult.rows[0].total);

  // Por categoria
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

  // Por forma de pagamento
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

  // Assinaturas do mês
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

  // Parcelamentos ativos (com parcelas ainda não pagas ou no futuro)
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

  // Tendência dos últimos 12 meses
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