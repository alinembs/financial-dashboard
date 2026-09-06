import { query, getClient } from '../db/pool.js';
import { NotFoundError, ForbiddenError } from '../utils/errors.js';

/**
 * Garante que uma referência (categoria / forma de pagamento) existe
 * e pertence ao usuário — própria (user_id) ou global (is_default).
 * @param {'categories'|'payment_methods'} table - allowlist, nunca interpolação aberta
 * @param {string} id - UUID da referência
 * @param {string} userId - UUID do usuário dono da transação
 * @param {string} label - nome amigável para erros (ex: 'Category')
 * @throws {NotFoundError} se a referência não existir
 * @throws {ForbiddenError} (403) se pertencer a outro usuário
 */
async function assertOwnedReference(table, id, userId, label) {
  if (!['categories', 'payment_methods'].includes(table)) {
    throw new Error(`Invalid reference table: ${table}`);
  }
  const result = await query(`SELECT id, user_id, is_default FROM ${table} WHERE id = $1`, [id]);
  const row = result.rows[0];
  if (!row) throw new NotFoundError(label);
  if (!row.is_default && row.user_id !== userId) {
    throw new ForbiddenError(`Access denied: ${label} does not belong to this user`);
  }
}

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
  // Ownership check ANTES de qualquer insert (vale p/ single e installment)
  if (data.category_id) {
    await assertOwnedReference('categories', data.category_id, userId, 'Category');
  }
  if (data.payment_method_id) {
    await assertOwnedReference('payment_methods', data.payment_method_id, userId, 'Payment method');
  }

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
  // IDOR fix (paridade com createTransaction): validar ownership das novas
  // referências antes do UPDATE. `null` desvincula e não precisa validar.
  // Regra de ownership: is_default OR user_id (ver assertOwnedReference).
  if (data.category_id !== undefined && data.category_id !== null) {
    await assertOwnedReference('categories', data.category_id, userId, 'Category');
  }
  if (data.payment_method_id !== undefined && data.payment_method_id !== null) {
    await assertOwnedReference('payment_methods', data.payment_method_id, userId, 'Payment method');
  }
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