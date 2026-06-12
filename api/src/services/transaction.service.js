import { query, getClient } from '../db/pool.js';
import { NotFoundError, ForbiddenError } from '../utils/errors.js';

export async function listTransactions(userId, filters = {}) {
  const conditions = ['t.user_id = $1'];
  const values = [userId];
  let i = 2;

  if (filters.month) {
    conditions.push(`TO_CHAR(t.date, 'YYYY-MM') = $${i++}`);
    values.push(filters.month);
  }
  if (filters.type) {
    conditions.push(`t.type = $${i++}`);
    values.push(filters.type);
  }
  if (filters.category_id) {
    conditions.push(`t.category_id = $${i++}`);
    values.push(filters.category_id);
  }
  if (filters.payment_method_id) {
    conditions.push(`t.payment_method_id = $${i++}`);
    values.push(filters.payment_method_id);
  }

  const result = await query(
    `SELECT
       t.*,
       c.name  AS category_name,  c.color AS category_color,  c.icon AS category_icon,
       pm.name AS payment_method_name, pm.type AS payment_method_type, pm.color AS payment_method_color
     FROM transactions t
     LEFT JOIN categories     c  ON t.category_id       = c.id
     LEFT JOIN payment_methods pm ON t.payment_method_id = pm.id
     WHERE ${conditions.join(' AND ')}
     ORDER BY t.date DESC, t.created_at DESC`,
    values
  );
  return result.rows;
}

export async function createTransaction(userId, data) {
  if (data.type === 'installment') {
    // Chama a função PL/pgSQL create_installments
    const result = await query(
      `SELECT create_installments($1,$2,$3,$4,$5,$6,$7) AS group_id`,
      [
        userId,
        data.description,
        data.amount,
        data.installments_count,
        data.date,
        data.category_id ?? null,
        data.payment_method_id ?? null,
      ]
    );
    const groupId = result.rows[0].group_id;
    const parcelas = await query(
      `SELECT * FROM transactions WHERE installment_group_id = $1 ORDER BY installment_number`,
      [groupId]
    );
    return { installment_group_id: groupId, installments: parcelas.rows };
  }

  const result = await query(
    `INSERT INTO transactions
       (user_id, type, description, amount, date, due_date, category_id, payment_method_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
    [
      userId, data.type, data.description, data.amount,
      data.date, data.due_date ?? null,
      data.category_id ?? null, data.payment_method_id ?? null,
    ]
  );
  return result.rows[0];
}

async function getOwned(id, userId) {
  const result = await query('SELECT * FROM transactions WHERE id = $1', [id]);
  const tx = result.rows[0];
  if (!tx) throw new NotFoundError('Transaction');
  if (tx.user_id !== userId) throw new ForbiddenError('Access denied');
  return tx;
}

export async function updateTransaction(id, userId, data) {
  await getOwned(id, userId);
  const fields = [], values = [];
  let i = 1;
  const allowed = ['description','amount','date','due_date','category_id','payment_method_id','is_paid'];
  for (const key of allowed) {
    if (data[key] !== undefined) {
      fields.push(`${key} = $${i++}`);
      values.push(data[key]);
    }
  }
  if (!fields.length) return getOwned(id, userId);
  values.push(id);
  const result = await query(
    `UPDATE transactions SET ${fields.join(', ')} WHERE id = $${i} RETURNING *`,
    values
  );
  return result.rows[0];
}

export async function deleteTransaction(id, userId) {
  await getOwned(id, userId);
  await query('DELETE FROM transactions WHERE id = $1', [id]);
}

export async function deleteInstallmentGroup(groupId, userId) {
  const check = await query(
    'SELECT id FROM transactions WHERE installment_group_id = $1 AND user_id = $2 LIMIT 1',
    [groupId, userId]
  );
  if (check.rows.length === 0) throw new NotFoundError('Installment group');
  const result = await query(
    'DELETE FROM transactions WHERE installment_group_id = $1 AND user_id = $2 RETURNING id',
    [groupId, userId]
  );
  return { deleted: result.rowCount };
}