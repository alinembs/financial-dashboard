import * as svc from '../services/installments.service.js';
import { success } from '../utils/response.js';

/**
 * GET /installments?month=YYYY-MM
 * Resposta: [{ id, description, amount, date, is_paid,
 *              installment_number, installment_total,
 *              installment_group_id, category, payment_method }]
 */
export const listByMonth = async (req, res, next) => {
  try {
    success(res, await svc.getInstallmentsByMonth(req.userId, req.query.month));
  } catch (e) { next(e); }
};
