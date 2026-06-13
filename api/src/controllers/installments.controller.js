import * as svc from '../services/installments.service.js';
import { success } from '../utils/response.js';

export const listByMonth = async (req, res, next) => {
  try {
    success(res, await svc.getInstallmentsByMonth(req.userId, req.query.month));
  } catch (e) { next(e); }
};
