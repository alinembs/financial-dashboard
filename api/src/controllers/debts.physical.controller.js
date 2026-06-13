import { success, created, noContent, paginated } from '../utils/response.js';
import * as svc from '../services/debts.physical.service.js';

export const list         = async (req,res,next) => { try { success(res,  await svc.listDebts(req.userId, req.query));                                  } catch(e){next(e);} };
export const create       = async (req,res,next) => { try { created(res,  await svc.createDebt(req.userId, req.body));                                  } catch(e){next(e);} };
export const get          = async (req,res,next) => { try { success(res,  await svc.getDebt(req.params.id, req.userId));                                } catch(e){next(e);} };
export const update       = async (req,res,next) => { try { success(res,  await svc.updateDebt(req.params.id, req.userId, req.body));                   } catch(e){next(e);} };
export const remove       = async (req,res,next) => { try { await svc.deleteDebt(req.params.id, req.userId, req.query.confirm === 'true'); noContent(res); } catch(e){next(e);} };
export const pay          = async (req,res,next) => { try { created(res,  await svc.addPayment(req.userId, req.params.id, req.body));                   } catch(e){next(e);} };
export const alerts       = async (req,res,next) => { try { success(res,  await svc.upcomingAlerts(req.userId));                                        } catch(e){next(e);} };
export const listPayments = async (req,res,next) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const result = await svc.listPayments(req.userId, req.params.id, +page, +limit);
    paginated(res, result.rows, { page: +page, limit: +limit, total: result.total });
  } catch(e) { next(e); }
};