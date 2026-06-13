import { success, created, noContent, paginated } from '../utils/response.js';
import * as svc from '../services/debts.legal.service.js';

export const list         = async (req,res,next) => { try { success(res,   await svc.listLegalDebts(req.userId, req.query));                              } catch(e){next(e);} };
export const create       = async (req,res,next) => { try { created(res,   await svc.createLegalDebt(req.userId, req.body));                              } catch(e){next(e);} };
export const get          = async (req,res,next) => { try { success(res,   await svc.getLegalDebt(req.params.id, req.userId));                            } catch(e){next(e);} };
export const update       = async (req,res,next) => { try { success(res,   await svc.updateLegalDebt(req.params.id, req.userId, req.body));               } catch(e){next(e);} };
export const remove       = async (req,res,next) => { try { success(res,   await svc.deleteLegalDebt(req.params.id, req.userId));                         } catch(e){next(e);} };
export const pay          = async (req,res,next) => { try { created(res,   await svc.payLegalDebt(req.userId, req.params.id, req.body));                  } catch(e){next(e);} };
export const alerts       = async (req,res,next) => { try { success(res,   await svc.alertsUpcomingLegalDebts(req.userId));                               } catch(e){next(e);} };
export const summary      = async (req,res,next) => { try { success(res,   await svc.summaryLegalDebts(req.userId));                                      } catch(e){next(e);} };
export const listPayments = async (req,res,next) => {
  try {
    const { page = 1, limit = 20 } = req.query;
    const result = await svc.listLegalDebtPayments(req.userId, req.params.id, +page, +limit);
    paginated(res, result.rows, { page: +page, limit: +limit, total: result.total });
  } catch(e) { next(e); }
};