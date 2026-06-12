import { query } from '../db/pool.js';
import { NotFoundError, ForbiddenError } from '../utils/errors.js';

export async function listPaymentMethods(userId) {
  const result = await query(
    `SELECT * FROM payment_methods
     WHERE is_default = TRUE OR user_id = $1
     ORDER BY is_default DESC, name`,
    [userId]
  );
  return result.rows;
}

export async function createPaymentMethod(userId, data) {
  const result = await query(
    `INSERT INTO payment_methods (user_id, name, type, color)
     VALUES ($1, $2, $3, $4) RETURNING *`,
    [userId, data.name, data.type, data.color ?? null]
  );
  return result.rows[0];
}

async function getOwned(id, userId) {
  const result = await query('SELECT * FROM payment_methods WHERE id = $1', [id]);
  const pm = result.rows[0];
  if (!pm) throw new NotFoundError('Payment method');
  if (pm.is_default) throw new ForbiddenError('Cannot modify a default payment method');
  if (pm.user_id !== userId) throw new ForbiddenError('Access denied');
  return pm;
}

export async function updatePaymentMethod(id, userId, data) {
  await getOwned(id, userId);
  const fields = [], values = [];
  let i = 1;
  if (data.name  !== undefined) { fields.push(`name = $${i++}`);  values.push(data.name); }
  if (data.type  !== undefined) { fields.push(`type = $${i++}`);  values.push(data.type); }
  if (data.color !== undefined) { fields.push(`color = $${i++}`); values.push(data.color); }
  if (!fields.length) return getOwned(id, userId);
  values.push(id);
  const result = await query(
    `UPDATE payment_methods SET ${fields.join(', ')} WHERE id = $${i} RETURNING *`,
    values
  );
  return result.rows[0];
}

export async function deletePaymentMethod(id, userId) {
  await getOwned(id, userId);
  await query('DELETE FROM payment_methods WHERE id = $1', [id]);
}