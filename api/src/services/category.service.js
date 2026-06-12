import { query } from '../db/pool.js';
import { NotFoundError, ForbiddenError } from '../utils/errors.js';

export async function listCategories(userId) {
  const result = await query(
    `SELECT * FROM categories
     WHERE is_default = TRUE OR user_id = $1
     ORDER BY is_default DESC, name`,
    [userId]
  );
  return result.rows;
}

export async function createCategory(userId, data) {
  const result = await query(
    `INSERT INTO categories (user_id, name, color, icon)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [userId, data.name, data.color ?? null, data.icon ?? null]
  );
  return result.rows[0];
}

async function getOwnedCategory(id, userId) {
  const result = await query('SELECT * FROM categories WHERE id = $1', [id]);
  const cat = result.rows[0];
  if (!cat) throw new NotFoundError('Category');
  if (cat.is_default) throw new ForbiddenError('Cannot modify a default category');
  if (cat.user_id !== userId) throw new ForbiddenError('Access denied');
  return cat;
}

export async function updateCategory(id, userId, data) {
  await getOwnedCategory(id, userId);
  const fields = [];
  const values = [];
  let i = 1;
  if (data.name !== undefined)  { fields.push(`name = $${i++}`);  values.push(data.name); }
  if (data.color !== undefined) { fields.push(`color = $${i++}`); values.push(data.color); }
  if (data.icon !== undefined)  { fields.push(`icon = $${i++}`);  values.push(data.icon); }
  if (!fields.length) return getOwnedCategory(id, userId);
  values.push(id);
  const result = await query(
    `UPDATE categories SET ${fields.join(', ')} WHERE id = $${i} RETURNING *`,
    values
  );
  return result.rows[0];
}

export async function deleteCategory(id, userId) {
  await getOwnedCategory(id, userId);
  await query('DELETE FROM categories WHERE id = $1', [id]);
}