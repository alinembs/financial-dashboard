import * as svc from '../services/dashboard.service.js';
import { success } from '../utils/response.js';

export const summary = async (req, res, next) => {
  try {
    success(res, await svc.getSummary(req.userId, req.query.month));
  } catch (e) { next(e); }
};

/**
 * GET /dashboard/monthly-variation?months=12&until=YYYY-MM
 * Resposta: [{ month, total, variation }]
 *   - variation: variação % em relação ao mês anterior (null no 1º mês)
 */
export const monthlyVariation = async (req, res, next) => {
  try {
    const { months = '12', until } = req.query;
    success(res, await svc.getMonthlyVariation(req.userId, months, until));
  } catch (e) { next(e); }
};
