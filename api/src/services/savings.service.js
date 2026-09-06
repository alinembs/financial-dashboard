import { query, withTransaction } from '../db/pool.js';
import { NotFoundError, ForbiddenError, AppError } from '../utils/errors.js';

const today = () => new Date().toISOString().slice(0, 10);

async function getOwned(id, userId) {
  const result = await query('SELECT * FROM savings_goals WHERE id = $1', [id]);
  const goal   = result.rows[0];
  if (!goal) throw new NotFoundError('Savings goal');
  if (goal.user_id !== userId) throw new ForbiddenError('Access denied');
  return goal;
}

export async function listGoals(userId, filters = {}) {
  const conditions = ['user_id = $1'];
  const values     = [userId];
  if (filters.status) { conditions.push(`status = $2`); values.push(filters.status); }

  const { rows } = await query(
    `SELECT * FROM savings_goals
     WHERE ${conditions.join(' AND ')}
     ORDER BY created_at DESC`,
    values
  );
  return rows;
}

export async function createGoal(userId, data) {
  const { rows } = await query(
    `INSERT INTO savings_goals
       (user_id, name, description, icon, color, target_amount, target_date,
        auto_contribution, auto_amount, auto_frequency)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING *`,
    [
      userId, data.name, data.description ?? null, data.icon ?? null, data.color ?? null,
      data.target_amount, data.target_date ?? null,
      data.auto_contribution ?? false, data.auto_amount ?? null, data.auto_frequency ?? null,
    ]
  );
  return rows[0];
}

export async function getGoal(id, userId) {
  const goal = await getOwned(id, userId);
  const { rows: txRows } = await query(
    `SELECT * FROM savings_transactions WHERE goal_id = $1 ORDER BY date DESC`,
    [id]
  );
  return { ...goal, transactions: txRows };
}

export async function updateGoal(id, userId, data) {
  const goal = await getOwned(id, userId);
  if (['completed', 'cancelled'].includes(goal.status))
    throw new AppError('Cannot edit a completed or cancelled goal', 400);

  const allowed = ['name','description','icon','color','target_amount',
                   'target_date','auto_contribution','auto_amount','auto_frequency'];
  const fields  = [];
  const values  = [];
  let   i       = 1;
  for (const key of allowed) {
    if (data[key] !== undefined) { fields.push(`${key} = $${i++}`); values.push(data[key]); }
  }
  if (!fields.length) return goal;

  fields.push('updated_at = NOW()');
  values.push(id);
  const { rows } = await query(
    `UPDATE savings_goals SET ${fields.join(', ')} WHERE id = $${i} RETURNING *`,
    values
  );
  return rows[0];
}

export async function deleteGoal(id, userId, confirmWithdrawal) {
  return withTransaction(async (client) => {
    const locked = await client.query(
      'SELECT * FROM savings_goals WHERE id = $1 FOR UPDATE',
      [id]
    );
    const goal = locked.rows[0];
    if (!goal) throw new NotFoundError('Savings goal');
    if (goal.user_id !== userId) throw new ForbiddenError('Access denied');
    if (['completed', 'cancelled'].includes(goal.status))
      throw new AppError('Goal is already closed', 400);
    // Re-checa o saldo DENTRO da tx, sob lock (evita corrida com deposit/withdraw)
    if (parseFloat(goal.current_amount) > 0 && !confirmWithdrawal)
      throw new AppError('Goal has balance. Send { confirm_withdrawal: true } to proceed', 400);

    if (parseFloat(goal.current_amount) > 0) {
      await client.query(
        `INSERT INTO savings_transactions (goal_id, user_id, type, amount, note, date)
         VALUES ($1,$2,'withdrawal',$3,'Auto-withdrawal on cancellation',$4)`,
        [id, userId, goal.current_amount, today()]
      );
    }
    const { rows } = await client.query(
      `UPDATE savings_goals SET status = 'cancelled', updated_at = NOW()
       WHERE id = $1 RETURNING id, status`,
      [id]
    );
    return rows[0];
  });
}

export async function deposit(userId, goalId, data) {
  return withTransaction(async (client) => {
    const locked = await client.query(
      'SELECT * FROM savings_goals WHERE id = $1 FOR UPDATE',
      [goalId]
    );
    const goal = locked.rows[0];
    if (!goal) throw new NotFoundError('Savings goal');
    if (goal.user_id !== userId) throw new ForbiddenError('Access denied');
    if (goal.status !== 'active') throw new AppError('Goal is not active', 400);

    const { rows: tx } = await client.query(
      `INSERT INTO savings_transactions (goal_id, user_id, type, amount, note, date, is_automatic, to_usable)
       VALUES ($1,$2,'deposit',$3,$4,$5,$6,$7) RETURNING *`,
      [goalId, userId, data.amount, data.note ?? null, data.date ?? today(), data.is_automatic ?? false, false]
    );
    const { rows: updated } = await client.query(
      `SELECT id, current_amount, status FROM savings_goals WHERE id = $1`, [goalId]
    );
    return { transaction: tx[0], goal: updated[0] };
  });
}

export async function withdraw(userId, goalId, data) {
  return withTransaction(async (client) => {
    const locked = await client.query(
      'SELECT * FROM savings_goals WHERE id = $1 FOR UPDATE',
      [goalId]
    );
    const goal = locked.rows[0];
    if (!goal) throw new NotFoundError('Savings goal');
    if (goal.user_id !== userId) throw new ForbiddenError('Access denied');
    // Re-checa o saldo DENTRO da tx, sob lock (fecha a janela check-then-insert)
    if (parseFloat(goal.current_amount) < data.amount)
      throw new AppError(`Insufficient balance. Available: ${goal.current_amount}`, 400);

    const { rows: tx } = await client.query(
      `INSERT INTO savings_transactions (goal_id, user_id, type, amount, note, date, to_usable)
       VALUES ($1,$2,'withdrawal',$3,$4,$5,$6) RETURNING *`,
      [goalId, userId, data.amount, data.note ?? null, data.date ?? today(), data.to_usable ?? false]
    );
    const { rows: updated } = await client.query(
      `SELECT id, current_amount, status FROM savings_goals WHERE id = $1`, [goalId]
    );
    return { transaction: tx[0], goal: updated[0] };
  });
}

export async function listTransactions(userId, goalId, page = 1, limit = 20, type) {
  await getOwned(goalId, userId);
  const offset     = (page - 1) * limit;
  const conditions = ['goal_id = $1'];
  const values     = [goalId, limit, offset];
  if (type) { conditions.push(`type = $4`); values.push(type); }

  const { rows } = await query(
    `SELECT * FROM savings_transactions
     WHERE ${conditions.join(' AND ')}
     ORDER BY date DESC, created_at DESC
     LIMIT $2 OFFSET $3`,
    values
  );
  const { rows: cnt } = await query(
    `SELECT COUNT(*) FROM savings_transactions WHERE goal_id = $1 ${type ? 'AND type = $2' : ''}`,
    type ? [goalId, type] : [goalId]
  );
  return { rows, total: parseInt(cnt[0].count) };
}