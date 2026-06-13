import { query, getClient } from '../db/pool.js';
import { NotFoundError, ForbiddenError, AppError } from '../utils/errors.js';

// ── helper ────────────────────────────────────────────────────
async function getOwned(id, userId) {
  const result = await query('SELECT * FROM legal_debtors WHERE id = $1', [id]);
  const debt = result.rows[0];
  if (!debt) throw new NotFoundError('Legal debt');
  if (debt.user_id !== userId) throw new ForbiddenError('Access denied');
  return debt;
}

function calcNextDueDate(dueDay, fromDate) {
  const base  = fromDate ? new Date(fromDate) : new Date();
  const year  = base.getFullYear();
  const month = base.getMonth();
  const day   = Math.min(dueDay, 28); // evita overflow em fev
  return new Date(year, month + 1, day).toISOString().slice(0, 10);
}

// ── list ──────────────────────────────────────────────────────
export async function listLegalDebts(userId, filters = {}) {
  const conditions = ['user_id = $1'];
  const values     = [userId];
  let   i          = 2;

  if (filters.status) { conditions.push(`status = $${i++}`);    values.push(filters.status); }
  if (filters.type)   { conditions.push(`debt_type = $${i++}`); values.push(filters.type); }

  const result = await query(
    `SELECT * FROM legal_debtors
     WHERE ${conditions.join(' AND ')}
     ORDER BY next_due_date ASC NULLS LAST`,
    values
  );
  return result.rows;
}

// ── create ────────────────────────────────────────────────────
export async function createLegalDebt(userId, data) {
  const next_due_date = calcNextDueDate(data.due_day);

  const result = await query(
    `INSERT INTO legal_debtors
       (user_id, institution_name, debt_type, contracted_amount, total_installments,
        current_installment, installment_amount, outstanding_balance,
        due_day, next_due_date, interest_rate, notes)
     VALUES ($1,$2,$3,$4,$5,1,$6,$4,$7,$8,$9,$10)
     RETURNING *`,
    [
      userId,
      data.institution_name,
      data.debt_type,
      data.contracted_amount,
      data.total_installments,
      data.installment_amount,
      data.due_day,
      next_due_date,
      data.interest_rate ?? null,
      data.notes ?? null,
    ]
  );
  return result.rows[0];
}

// ── getById ───────────────────────────────────────────────────
export async function getLegalDebt(id, userId) {
  const debt = await getOwned(id, userId);

  const payments = await query(
    `SELECT * FROM legal_debt_payments
     WHERE legal_debtor_id = $1
     ORDER BY payment_date DESC`,
    [id]
  );
  return { ...debt, payments: payments.rows };
}

// ── update ────────────────────────────────────────────────────
export async function updateLegalDebt(id, userId, data) {
  const debt   = await getOwned(id, userId);
  const fields = [];
  const values = [];
  let   i      = 1;

  const allowed = ['institution_name', 'notes', 'due_day', 'status'];
  for (const key of allowed) {
    if (data[key] !== undefined) {
      fields.push(`${key} = $${i++}`);
      values.push(data[key]);
    }
  }

  // Recalcula next_due_date se due_day mudou
  if (data.due_day !== undefined) {
    fields.push(`next_due_date = $${i++}`);
    values.push(calcNextDueDate(data.due_day, debt.next_due_date));
  }

  if (!fields.length) return debt;

  fields.push(`updated_at = NOW()`);
  values.push(id);

  const result = await query(
    `UPDATE legal_debtors SET ${fields.join(', ')} WHERE id = $${i} RETURNING *`,
    values
  );
  return result.rows[0];
}

// ── softDelete ────────────────────────────────────────────────
export async function deleteLegalDebt(id, userId) {
  await getOwned(id, userId);
  const result = await query(
    `UPDATE legal_debtors SET status = 'cancelled', updated_at = NOW()
     WHERE id = $1 RETURNING id, status`,
    [id]
  );
  return result.rows[0];
}

// ── addPayment (com transação) ────────────────────────────────
export async function payLegalDebt(userId, debtId, data) {
  const debt = await getOwned(debtId, userId);

  if (debt.status !== 'active')
    throw new AppError('Cannot pay an inactive debt', 400);

  const client = await getClient();
  try {
    await client.query('BEGIN');

    const { rows: payRows } = await client.query(
      `INSERT INTO legal_debt_payments
         (legal_debtor_id, user_id, installment_number, amount_paid, payment_date, note)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [
        debtId, userId,
        data.installment_number,
        data.amount_paid,
        data.payment_date ?? new Date().toISOString().slice(0, 10),
        data.note ?? null,
      ]
    );

    const newInstallment = debt.current_installment + 1;
    const newBalance     = Math.max(0, parseFloat(debt.outstanding_balance) - data.amount_paid);
    const finished       = newInstallment > debt.total_installments || newBalance <= 0;
    const newStatus      = finished ? 'paid' : 'active';
    const newNextDue     = finished ? null : calcNextDueDate(debt.due_day, debt.next_due_date);

    const { rows: debtRows } = await client.query(
      `UPDATE legal_debtors
       SET current_installment = $2,
           outstanding_balance = $3,
           status              = $4,
           next_due_date       = $5,
           updated_at          = NOW()
       WHERE id = $1
       RETURNING *`,
      [debtId, newInstallment, newBalance, newStatus, newNextDue]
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

// ── listPayments ──────────────────────────────────────────────
export async function listLegalDebtPayments(userId, debtId, page = 1, limit = 20) {
  await getOwned(debtId, userId);
  const offset = (page - 1) * limit;

  const { rows } = await query(
    `SELECT * FROM legal_debt_payments
     WHERE legal_debtor_id = $1
     ORDER BY payment_date DESC
     LIMIT $2 OFFSET $3`,
    [debtId, limit, offset]
  );
  const { rows: cnt } = await query(
    `SELECT COUNT(*) FROM legal_debt_payments WHERE legal_debtor_id = $1`,
    [debtId]
  );
  return { rows, total: parseInt(cnt[0].count) };
}

// ── upcomingAlerts ────────────────────────────────────────────
export async function alertsUpcomingLegalDebts(userId) {
  const { rows } = await query(
    `SELECT id, institution_name, installment_amount, next_due_date,
            current_installment, total_installments, debt_type
     FROM legal_debtors
     WHERE user_id = $1
       AND status = 'active'
       AND next_due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days'
     ORDER BY next_due_date ASC`,
    [userId]
  );
  return rows;
}

// ── summary ───────────────────────────────────────────────────
export async function summaryLegalDebts(userId) {
  const { rows: totals } = await query(
    `SELECT COALESCE(SUM(outstanding_balance), 0) AS total_legal_debt,
            COUNT(*) AS active_count
     FROM legal_debtors WHERE user_id = $1 AND status = 'active'`,
    [userId]
  );
  const { rows: byType } = await query(
    `SELECT debt_type,
            COALESCE(SUM(outstanding_balance), 0) AS total,
            COUNT(*) AS count
     FROM legal_debtors WHERE user_id = $1 AND status = 'active'
     GROUP BY debt_type ORDER BY total DESC`,
    [userId]
  );
  const { rows: nextPayments } = await query(
    `SELECT id, institution_name, installment_amount, next_due_date,
            current_installment, total_installments, debt_type
     FROM legal_debtors
     WHERE user_id = $1 AND status = 'active' AND next_due_date IS NOT NULL
     ORDER BY next_due_date ASC LIMIT 5`,
    [userId]
  );
  return { ...totals[0], by_type: byType, next_payments: nextPayments };
}