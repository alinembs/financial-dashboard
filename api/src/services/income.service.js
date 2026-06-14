import { query, getClient } from '../db/pool.js';
import { NotFoundError, ForbiddenError, AppError } from '../utils/errors.js';

const today = () => new Date().toISOString().slice(0, 10);

function addMonths(dateStr, n) {
  const d = new Date(dateStr);
  d.setMonth(d.getMonth() + n);
  return d.toISOString().slice(0, 10);
}

async function getOwned(id, userId) {
  const result = await query('SELECT * FROM incomes WHERE id = $1', [id]);
  const income = result.rows[0];
  if (!income) throw new NotFoundError('Income');
  if (income.user_id !== userId) throw new ForbiddenError('Access denied');
  return income;
}

// ── list ──────────────────────────────────────────────────────
export async function listIncomes({ userId, month, type, isReceived }) {
  const conditions = ["i.user_id = $1"];   // ← prefixo "i." adicionado
  const params = [userId];
  let idx = 2;

  if (month) {
    conditions.push(`TO_CHAR(COALESCE(i.received_date, i.expected_date), 'YYYY-MM') = $${idx++}`);
    params.push(month);
  }
  if (type) {
    conditions.push(`i.type = $${idx++}`);
    params.push(type);
  }
  if (isReceived !== undefined) {
    conditions.push(`i.is_received = $${idx++}`);
    params.push(isReceived === "true");
  }

  const sql = `
    SELECT
      i.*,
      ic.name  AS category_name,
      ic.color AS category_color,
      ic.icon  AS category_icon
    FROM incomes i
    LEFT JOIN income_categories ic ON ic.id = i.category_id
    WHERE ${conditions.join(" AND ")}
    ORDER BY COALESCE(i.received_date, i.expected_date) DESC
  `;

  return query(sql, params);
}
// ── create (com geração de recorrências) ─────────────────────
export async function createIncome(userId, data) {
  const client = await getClient();
  try {
    await client.query('BEGIN');

    const recurrence_group_id = data.is_recurring
      ? (await client.query('SELECT gen_random_uuid() AS id')).rows[0].id
      : null;

    const base = [
      userId, data.category_id ?? null, data.type, data.description,
      data.source ?? null, data.amount,
      data.received_date ?? null, data.is_recurring ?? false,
      data.recurrence_frequency ?? null, data.is_received ?? false,
      data.expected_date ?? null, data.notes ?? null, recurrence_group_id,
    ];

    const { rows: first } = await client.query(
      `INSERT INTO incomes
         (user_id, category_id, type, description, source, amount,
          received_date, is_recurring, recurrence_frequency, is_received,
          expected_date, notes, recurrence_group_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
      base
    );

    const result = [first[0]];

    // Gera 12 meses futuros se recorrente
    if (data.is_recurring && data.expected_date) {
      for (let m = 1; m <= 12; m++) {
        const futureDate = addMonths(data.expected_date, m);
        const { rows: future } = await client.query(
          `INSERT INTO incomes
             (user_id, category_id, type, description, source, amount,
              is_recurring, recurrence_frequency, is_received,
              expected_date, notes, recurrence_group_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,$9,$10,$11)
           RETURNING *`,
          [
            userId, data.category_id ?? null, data.type, data.description,
            data.source ?? null, data.amount, true, data.recurrence_frequency,
            futureDate, data.notes ?? null, recurrence_group_id,
          ]
        );
        result.push(future[0]);
      }
    }

    await client.query('COMMIT');
    return data.is_recurring ? { recurrence_group_id, incomes: result } : result[0];
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// ── getById ───────────────────────────────────────────────────
export async function getIncome(id, userId) {
  const income = await getOwned(id, userId);
  const { rows: cat } = await query(
    `SELECT name, color, icon FROM income_categories WHERE id = $1`,
    [income.category_id]
  );
  return { ...income, category: cat[0] ?? null };
}

// ── update ────────────────────────────────────────────────────
export async function updateIncome(id, userId, data) {
  const income  = await getOwned(id, userId);
  const scope   = data.apply_to ?? 'this';
  const allowed = ['category_id','type','description','source','amount',
                   'received_date','is_recurring','recurrence_frequency',
                   'is_received','expected_date','notes'];
  const fields  = [];
  const values  = [];
  let   i       = 1;
  for (const key of allowed) {
    if (data[key] !== undefined) { fields.push(`${key} = $${i++}`); values.push(data[key]); }
  }
  if (!fields.length) return income;

  fields.push('updated_at = NOW()');

  let whereClause, whereValues;
  if (scope === 'this' || !income.recurrence_group_id) {
    whereClause  = `id = $${i}`;
    whereValues  = [...values, id];
  } else if (scope === 'this_and_future') {
    const ref    = income.expected_date ?? income.received_date;
    whereClause  = `recurrence_group_id = $${i} AND COALESCE(expected_date, received_date) >= $${i+1}`;
    whereValues  = [...values, income.recurrence_group_id, ref];
  } else { // all
    whereClause  = `recurrence_group_id = $${i}`;
    whereValues  = [...values, income.recurrence_group_id];
  }

  const { rows } = await query(
    `UPDATE incomes SET ${fields.join(', ')} WHERE ${whereClause} RETURNING *`,
    whereValues
  );
  return scope === 'this' ? rows[0] : rows;
}

// ── delete ────────────────────────────────────────────────────
export async function deleteIncome(id, userId, scope = 'this') {
  const income = await getOwned(id, userId);

  if (scope === 'this' || !income.recurrence_group_id) {
    await query('DELETE FROM incomes WHERE id = $1', [id]);
  } else if (scope === 'this_and_future') {
    const ref = income.expected_date ?? income.received_date;
    await query(
      `DELETE FROM incomes
       WHERE recurrence_group_id = $1
         AND COALESCE(expected_date, received_date) >= $2`,
      [income.recurrence_group_id, ref]
    );
  } else {
    await query('DELETE FROM incomes WHERE recurrence_group_id = $1', [income.recurrence_group_id]);
  }
}

// ── markReceived ──────────────────────────────────────────────
export async function markReceived(id, userId, data) {
  await getOwned(id, userId);
  const fields  = [`is_received = true`, `updated_at = NOW()`];
  const values  = [id];
  let   i       = 2;
  if (data.received_date) { fields.push(`received_date = $${i++}`); values.push(data.received_date); }
  if (data.amount)        { fields.push(`amount = $${i++}`);        values.push(data.amount); }

  const { rows } = await query(
    `UPDATE incomes SET ${fields.join(', ')} WHERE id = $1 RETURNING *`, values
  );
  return rows[0];
}

// ── categories ────────────────────────────────────────────────
export async function listCategories(userId) {
  const { rows } = await query(
    `SELECT * FROM income_categories
     WHERE user_id = $1 OR is_default = true
     ORDER BY is_default DESC, name ASC`,
    [userId]
  );
  return rows;
}

export async function createCategory(userId, data) {
  const { rows } = await query(
    `INSERT INTO income_categories (user_id, name, color, icon)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [userId, data.name, data.color ?? null, data.icon ?? null]
  );
  return rows[0];
}

export async function updateCategory(id, userId, data) {
  const result = await query(
    `SELECT * FROM income_categories WHERE id = $1`, [id]
  );
  const cat = result.rows[0];
  if (!cat) throw new NotFoundError('Category');
  if (cat.user_id !== userId) throw new ForbiddenError('Access denied');
  if (cat.is_default) throw new AppError('Cannot edit a default category', 400);

  const fields = [], values = [];
  let i = 1;
  if (data.name)  { fields.push(`name = $${i++}`);  values.push(data.name); }
  if (data.color) { fields.push(`color = $${i++}`); values.push(data.color); }
  if (data.icon)  { fields.push(`icon = $${i++}`);  values.push(data.icon); }
  if (!fields.length) return cat;

  values.push(id);
  const { rows } = await query(
    `UPDATE income_categories SET ${fields.join(', ')} WHERE id = $${i} RETURNING *`, values
  );
  return rows[0];
}

export async function deleteCategory(id, userId) {
  const result = await query(`SELECT * FROM income_categories WHERE id = $1`, [id]);
  const cat = result.rows[0];
  if (!cat) throw new NotFoundError('Category');
  if (cat.user_id !== userId) throw new ForbiddenError('Access denied');
  if (cat.is_default) throw new AppError('Cannot delete a default category', 400);
  await query('DELETE FROM income_categories WHERE id = $1', [id]);
}

// ── summary ───────────────────────────────────────────────────
export async function summaryIncomes(userId, month) {
  const targetMonth = month ?? today().slice(0, 7);

  const { rows: totals } = await query(
    `SELECT
       COALESCE(SUM(amount) FILTER (WHERE is_received = true),  0) AS total_received,
       COALESCE(SUM(amount) FILTER (WHERE is_received = false), 0) AS total_expected
     FROM incomes
     WHERE user_id = $1
       AND TO_CHAR(COALESCE(received_date, expected_date), 'YYYY-MM') = $2`,
    [userId, targetMonth]
  );
  const { rows: byType } = await query(
    `SELECT type,
       SUM(amount) AS total,
       ROUND(100.0 * SUM(amount) / NULLIF(SUM(SUM(amount)) OVER (), 0), 2)::float AS percentage
     FROM incomes
     WHERE user_id = $1 AND is_received = true
       AND TO_CHAR(received_date, 'YYYY-MM') = $2
     GROUP BY type ORDER BY total DESC`,
    [userId, targetMonth]
  );
  const { rows: byCategory } = await query(
    `SELECT COALESCE(c.name, 'Sem categoria') AS category, c.color,
       SUM(i.amount) AS total,
       ROUND(100.0 * SUM(i.amount) / NULLIF(SUM(SUM(i.amount)) OVER (), 0), 2)::float AS percentage
     FROM incomes i
     LEFT JOIN income_categories c ON i.category_id = c.id
     WHERE i.user_id = $1 AND i.is_received = true
       AND TO_CHAR(i.received_date, 'YYYY-MM') = $2
     GROUP BY c.name, c.color ORDER BY total DESC`,
    [userId, targetMonth]
  );
  const { rows: trend } = await query(
    `SELECT TO_CHAR(received_date, 'YYYY-MM') AS month, SUM(amount) AS total
     FROM incomes
     WHERE user_id = $1 AND is_received = true
       AND received_date >= (CURRENT_DATE - INTERVAL '12 months')
     GROUP BY TO_CHAR(received_date, 'YYYY-MM')
     ORDER BY month ASC`,
    [userId]
  );
  const prevMonth = addMonths(targetMonth + '-01', -12).slice(0, 7);
  const { rows: yoyRows } = await query(
    `SELECT
       COALESCE(SUM(amount) FILTER (WHERE TO_CHAR(received_date,'YYYY-MM') = $2), 0) AS current_month,
       COALESCE(SUM(amount) FILTER (WHERE TO_CHAR(received_date,'YYYY-MM') = $3), 0) AS prev_year_month
     FROM incomes WHERE user_id = $1 AND is_received = true`,
    [userId, targetMonth, prevMonth]
  );
  const { current_month, prev_year_month } = yoyRows[0];
  const yoy_growth = prev_year_month > 0
    ? parseFloat((((current_month - prev_year_month) / prev_year_month) * 100).toFixed(2))
    : null;

  return {
    ...totals[0], by_type: byType, by_category: byCategory,
    monthly_trend: trend, yoy_growth,
  };
}

// ── forecast ──────────────────────────────────────────────────
export async function forecastIncomes(userId, limit = 10) {
  const { rows } = await query(
    `SELECT i.*, c.name AS category_name
     FROM incomes i
     LEFT JOIN income_categories c ON i.category_id = c.id
     WHERE i.user_id = $1
       AND i.is_received = false
       AND i.expected_date >= CURRENT_DATE
     ORDER BY i.expected_date ASC
     LIMIT $2`,
    [userId, limit]
  );
  return rows;
}