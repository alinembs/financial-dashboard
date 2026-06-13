import { success, created, noContent, paginated } from '../utils/response.js';
import * as svc from '../services/savings.service.js';

export const listGoals   = async (req,res,next) => { try { success(res,  await svc.listGoals(req.userId, req.query));                                } catch(e){next(e);} };
export const createGoal  = async (req,res,next) => { try { created(res,  await svc.createGoal(req.userId, req.body));                                } catch(e){next(e);} };
export const getGoal     = async (req,res,next) => { try { success(res,  await svc.getGoal(req.params.id, req.userId));                              } catch(e){next(e);} };
export const updateGoal  = async (req,res,next) => { try { success(res,  await svc.updateGoal(req.params.id, req.userId, req.body));                 } catch(e){next(e);} };
export const deleteGoal  = async (req,res,next) => { try { success(res,  await svc.deleteGoal(req.params.id, req.userId, req.body?.confirm_withdrawal)); } catch(e){next(e);} };
export const deposit     = async (req,res,next) => { try { created(res,  await svc.deposit(req.userId, req.params.id, req.body));                    } catch(e){next(e);} };
export const withdraw    = async (req,res,next) => { try { created(res,  await svc.withdraw(req.userId, req.params.id, req.body));                   } catch(e){next(e);} };
export const listTx      = async (req,res,next) => {
  try {
    const { page = 1, limit = 20, type } = req.query;
    const result = await svc.listTransactions(req.userId, req.params.id, +page, +limit, type);
    paginated(res, result.rows, { page: +page, limit: +limit, total: result.total });
  } catch(e) { next(e); }
};