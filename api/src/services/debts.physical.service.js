import { query, getClient } from '../db/pool.js';
import { NotFoundError, ForbiddenError, AppError } from '../utils/errors.js';

const today = () => new Date().toISOString().slice(0, 10);

async function getOwned(id, userId) {
  const result = await query('SELECT * FROM physical_debtors WHERE id = $1', [id]);
  const debt   = result.rows[0];
  if (!debt) throw new NotFoundError('Physical debt');
  if (debt.user_id !== userId) throw new ForbiddenError('Access denied');
  return debt;
}

export async function listDebts(userId, filters = {}) {
  const conditions = ['user_id = $1'];
  const values     = [userId];
  if (filters.status) { conditions.push(`status = $2`); values.push(filters.status); }

  const { rows } = await query(
    `SELECT * FROM physical_debtors
     WHERE ${conditions.join(' AND ')}
     ORDER BY due_date ASC NULLS LAST, created_at DESC`,
    values
  );
  return rows;
}

export async function createDebt(userId, data) {
  const { rows } = await query(
    `INSERT INTO physical_debtors
       (user_id, name, contact, original_amount, current_balance, due_date, notes)
     VALUES ($1,$2,$3,$4,$4,$5,$6)
     RETURNING *`,
    [userId, data.name, data.contact ?? null,
     data.original_amount, data.due_date ?? null, data.notes ?? null]
  );
  return rows[0];
}

export async function getDebt(id, userId) {
  const debt = await getOwned(id, userId);

  // balance_after via window function
  const { rows: payments } = await query(
    `SELECT *,
       $2::numeric - COALESCE(
         SUM(amount) OVER (
           PARTITION BY debtor_id
           ORDER BY payment_date ASC, created_at ASC
           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
         ), 0
       ) AS balance_after
     FROM physical_debt_payments
     WHERE debtor_id = $1
     ORDER BY payment_date DESC`,
    [id, debt.original_amount]
  );
  return { ...debt, payments };
}

export async function updateDebt(id, userId, data) {
  await getOwned(id, userId);
  const allowed = ['name', 'contact', 'due_date', 'notes', 'status'];
  const fields  = [];
  const values  = [];
  let   i       = 1;
  for (const key of allowed) {
    if (data[key] !== undefined) { fields.push(`${key} = $${i++}`); values.push(data[key]); }
  }
  if (!fields.length) return getOwned(id, userId);

  fields.push('updated_at = NOW()');
  values.push(id);
  const { rows } = await query(
    `UPDATE physical_debtors SET ${fields.join(', ')} WHERE id = $${i} RETURNING *`,
    values
  );
  return rows[0];
}

export async function deleteDebt(id, userId, confirm) {
  const debt = await getOwned(id, userId);
  if (debt.status !== 'paid' && !confirm)
    throw new AppError('Add ?confirm=true to delete an active debt', 400);
  await query('DELETE FROM physical_debtors WHERE id = $1', [id]);
}

export async function addPayment(userId, debtorId, data) {
  const debt = await getOwned(debtorId, userId);
  if (debt.status === 'paid') throw new AppError('Debt is already paid', 400);
  if (data.amount > parseFloat(debt.current_balance))
    throw new AppError(`Amount exceeds balance. Remaining: ${debt.current_balance}`, 400);

  const client = await getClient();
  try {
    await client.query('BEGIN');

    const { rows: payRows } = await client.query(
      `INSERT INTO physical_debt_payments (debtor_id, user_id, amount, payment_date, note)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [debtorId, userId, data.amount, data.payment_date ?? today(), data.note ?? null]
    );

    const newBalance = Math.max(0, parseFloat(debt.current_balance) - data.amount);
    const newStatus  = newBalance <= 0 ? 'paid' : 'active';

    const { rows: debtRows } = await client.query(
      `UPDATE physical_debtors
       SET current_balance = $2, status = $3, updated_at = NOW()
       WHERE id = $1 RETURNING id, current_balance, status`,
      [debtorId, newBalance, newStatus]
    );

    await client.query('COMMIT');
    return { payment: payRows[0], debt: debtRows[0] };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function listPayments(userId, debtorId, page = 1, limit = 20) {
  const debt   = await getOwned(debtorId, userId);
  const offset = (page - 1) * limit;

  const { rows } = await query(
    `SELECT *,
       $2::numeric - COALESCE(
         SUM(amount) OVER (
           ORDER BY payment_date ASC, created_at ASC
           ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
         ), 0
       ) AS balance_after
     FROM physical_debt_payments
     WHERE debtor_id = $1
     ORDER BY payment_date DESC
     LIMIT $3 OFFSET $4`,
    [debtorId, debt.original_amount, limit, offset]
  );
  const { rows: cnt } = await query(
    `SELECT COUNT(*) FROM physical_debt_payments WHERE debtor_id = $1`, [debtorId]
  );
  return { rows, total: parseInt(cnt[0].count) };
}

export async function upcomingAlerts(userId) {
  const { rows } = await query(
    `SELECT * FROM physical_debtors
     WHERE user_id = $1 AND status = 'active'
       AND due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days'
     ORDER BY due_date ASC`,
    [userId]
  );
  return rows;
}