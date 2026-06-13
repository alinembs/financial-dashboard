import { success, created, noContent } from '../utils/response.js';
import * as svc from '../services/income.service.js';

export const list           = async (req,res,next) => { try { success(res,  await svc.listIncomes(req.userId, req.query));                                     } catch(e){next(e);} };
export const create         = async (req,res,next) => { try { created(res,  await svc.createIncome(req.userId, req.body));                                     } catch(e){next(e);} };
export const get            = async (req,res,next) => { try { success(res,  await svc.getIncome(req.params.id, req.userId));                                   } catch(e){next(e);} };
export const update         = async (req,res,next) => { try { success(res,  await svc.updateIncome(req.params.id, req.userId, req.body));                      } catch(e){next(e);} };
export const remove         = async (req,res,next) => { try { await svc.deleteIncome(req.params.id, req.userId, req.query.scope); noContent(res);              } catch(e){next(e);} };
export const markReceived   = async (req,res,next) => { try { success(res,  await svc.markReceived(req.params.id, req.userId, req.body));                      } catch(e){next(e);} };
export const listCategories = async (req,res,next) => { try { success(res,  await svc.listCategories(req.userId));                                             } catch(e){next(e);} };
export const createCategory = async (req,res,next) => { try { created(res,  await svc.createCategory(req.userId, req.body));                                   } catch(e){next(e);} };
export const updateCategory = async (req,res,next) => { try { success(res,  await svc.updateCategory(req.params.id, req.userId, req.body));                    } catch(e){next(e);} };
export const deleteCategory = async (req,res,next) => { try { await svc.deleteCategory(req.params.id, req.userId); noContent(res);                             } catch(e){next(e);} };
export const summary        = async (req,res,next) => { try { success(res,  await svc.summaryIncomes(req.userId, req.query.month));                            } catch(e){next(e);} };
export const forecast       = async (req,res,next) => { try { success(res,  await svc.forecastIncomes(req.userId, req.query.limit ? +req.query.limit : 10));   } catch(e){next(e);} };