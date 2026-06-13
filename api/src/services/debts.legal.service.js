import { query } from "../db/pool.js";
import { NotFoundError, ForbiddenError } from "../utils/errors.js";

export async function listLegalDebts(userId) {
  const result = await query(
    `SELECT * FROM legal_debts
     WHERE user_id = $1
     ORDER BY created_at DESC`,
    [userId],
  );
  return result.rows;
}

export async function createLegalDebt(userId, data) {
  const result = await query(
    `INSERT INTO legal_debts (user_id, title, amount, due_date)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [userId, data.title, data.amount, data.due_date],
  );
  return result.rows[0];
}

async function getOwnedLegalDebt(id, userId) {
  const result = await query("SELECT * FROM legal_debts WHERE id = $1", [id]);
  const debt = result.rows[0];
  if (!debt) throw new NotFoundError("Legal Debt");
  if (debt.user_id !== userId) throw new ForbiddenError("Access denied");
  return debt;
}

export async function updateLegalDebt(id, userId, data) {
  await getOwnedLegalDebt(id, userId);
  const fields = [];
  const values = [];
  let i = 1;
  if (data.title !== undefined) {
    fields.push(`title = $${i++}`);
    values.push(data.title);
  }
  if (data.amount !== undefined) {
    fields.push(`amount = $${i++}`);
    values.push(data.amount);
  }
  if (data.due_date !== undefined) {
    fields.push(`due_date = $${i++}`);
    values.push(data.due_date);
  }
  if (!fields.length) return getOwnedLegalDebt(id, userId);
  values.push(id);
  const result = await query(
    `UPDATE legal_debts SET ${fields.join(", ")} WHERE id = $${i} RETURNING *`,
    values,
  );
  return result.rows[0];
}

export async function deleteLegalDebt(id, userId) {
  await getOwnedLegalDebt(id, userId);
  await query("DELETE FROM legal_debts WHERE id = $1", [id]);
}

export async function summaryLegalDebts(userId) {
  const { rows: totals } = await db.query(
    `SELECT
           COALESCE(SUM(outstanding_balance), 0) AS total_legal_debt,
           COUNT(*) AS active_count
         FROM legal_debtors WHERE user_id = $1 AND status = 'active'`,
    [userId],
  );

  const { rows: byType } = await db.query(
    `SELECT debt_type,
           COALESCE(SUM(outstanding_balance), 0) AS total,
           COUNT(*) AS count
         FROM legal_debtors WHERE user_id = $1 AND status = 'active'
         GROUP BY debt_type ORDER BY total DESC`,
    [userId],
  );

  const { rows: nextPayments } = await db.query(
    `SELECT id, institution_name, installment_amount, next_due_date,
                current_installment, total_installments, debt_type
         FROM legal_debtors
         WHERE user_id = $1 AND status = 'active' AND next_due_date IS NOT NULL
         ORDER BY next_due_date ASC LIMIT 5`,
    [userId],
  );

  return {
    data: { ...totals[0], by_type: byType, next_payments: nextPayments },
  };
}

export async function alertsUpcomingLegalDebts(userId) {
  const { rows } = await db.query(
    `SELECT id, institution_name, installment_amount, next_due_date,
                current_installment, total_installments
         FROM legal_debtors
         WHERE user_id = $1
           AND status = 'active'
           AND next_due_date BETWEEN CURRENT_DATE AND CURRENT_DATE + INTERVAL '7 days'
         ORDER BY next_due_date ASC`,
    [userId],
  );
  return rows;
}
export async function debtsLegal(userId, filter, params, status, type) {
  if (status) filters.push(`status = $${params.push(status)}`);
  if (type) filters.push(`debt_type = $${params.push(type)}`);
  const where = filters.length ? "AND " + filters.join(" AND ") : "";

  const { rows } = await db.query(
    `SELECT * FROM legal_debt_evolution WHERE user_id = $1 ${where}
       ORDER BY next_due_date ASC NULLS LAST`,
    params,
  );
  return rows;
}

export async function createPamentLegalDebt(userId, debtId, data) {
  const debt = await getOwnedLegalDebt(debtId, userId);
  if (debt.status !== "active") throw new ForbiddenError("Cannot pay inactive debt");

  const result = await query(
    `INSERT INTO legal_debt_payments (legal_debt_id, amount, paid_at)
     VALUES ($1, $2, NOW())
     RETURNING *`,
    [debtId, data.amount],
  );

  const payment = result.rows[0];
  await query(
    `UPDATE legal_debts
     SET outstanding_balance = outstanding_balance - $1,
         updated_at = NOW(),
         status = CASE WHEN outstanding_balance - $1 <= 0 THEN 'paid' ELSE status END
     WHERE id = $2`,
    [payment.amount, debtId],
  );

  return payment;
}

export async function listLegalDebtPayments(userId, debtId) {
  await getOwnedLegalDebt(debtId, userId);
  const result = await query(
    `SELECT * FROM legal_debt_payments
     WHERE legal_debt_id = $1
     ORDER BY paid_at DESC`,
    [debtId],
  );
  return result.rows;
}