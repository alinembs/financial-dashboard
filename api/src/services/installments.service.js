import { query } from '../db/pool.js';

/**
 * Retorna todas as parcelas (type = 'installment') cujo campo `date`
 * pertence ao mês solicitado, com joins em categoria e forma de pagamento.
 *
 * @param {string} userId
 * @param {string} month  - formato 'YYYY-MM' (padrão: mês atual)
 * @returns {Array}
 */
export async function getInstallmentsByMonth(userId, month) {
  const monthParam = month && /^\d{4}-\d{2}$/.test(month)
    ? month
    : new Date().toISOString().slice(0, 7);

  const result = await query(
    `SELECT
       t.id,
       t.description,
       t.amount,
       t.date,
       t.due_date,
       t.is_paid,
       t.installment_number,
       t.installment_total,
       t.installment_group_id,
       c.id   AS category_id,
       c.name AS category_name,
       c.color AS category_color,
       c.icon  AS category_icon,
       pm.id   AS payment_method_id,
       pm.name AS payment_method_name,
       pm.type AS payment_method_type,
       pm.color AS payment_method_color
     FROM transactions t
     LEFT JOIN categories     c  ON t.category_id        = c.id
     LEFT JOIN payment_methods pm ON t.payment_method_id = pm.id
     WHERE t.user_id = $1
       AND t.type    = 'installment'
       AND TO_CHAR(t.date, 'YYYY-MM') = $2
     ORDER BY t.date, t.installment_number`,
    [userId, monthParam]
  );

  return result.rows.map((r) => ({
    id: r.id,
    description: r.description,
    amount: Number(r.amount),
    date: r.date,
    due_date: r.due_date,
    is_paid: r.is_paid,
    installment_number: r.installment_number,
    installment_total: r.installment_total,
    installment_group_id: r.installment_group_id,
    category: r.category_id
      ? { id: r.category_id, name: r.category_name, color: r.category_color, icon: r.category_icon }
      : null,
    payment_method: r.payment_method_id
      ? { id: r.payment_method_id, name: r.payment_method_name, type: r.payment_method_type, color: r.payment_method_color }
      : null,
  }));
}
