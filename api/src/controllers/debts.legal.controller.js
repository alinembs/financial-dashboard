import { success, created, noContent } from '../utils/response.js';
import * as svc from '../services/debts.legal.service.js';

export const list   = async (req,res,next) => { try { success(res, await svc.listLegalDebts(req.userId)); } catch(e){next(e);} };
export const create = async (req,res,next) => { try { created(res, await svc.createLegalDebt(req.userId, req.body)); } catch(e){next(e);} };
export const update = async (req,res,next) => { try { success(res, await svc.updateLegalDebt(req.params.id, req.userId, req.body)); } catch(e){next(e);} };
export const remove = async (req,res,next) => { try { await svc.deleteLegalDebt(req.params.id, req.userId); noContent(res); } catch(e){next(e);} };
export const get    = async (req,res,next) => { try { success(res, await svc.summaryLegalDebts(req.params.id, req.userId)); } catch(e){next(e);} };
export const pay    = async (req,res,next) => { try { success(res, await svc.createPamentLegalDebt(req.userId, req.params.id, req.body)); } catch(e){next(e);} };
export const listPayments = async (req,res,next) => { try { success(res, await svc.listLegalDebtPayments(req.userId, req.params.id)); } catch(e){next(e);} };
export const alert = async (req,res,next) => { try { success(res, await svc.alertsUpcomingLegalDebts(req.userId, req.params.id)); } catch(e){next(e);} };
export const get_filtros    = async (req,res,next) => { try { success(res, await svc.debtsLegal(req.params.id, req.userId)); } catch(e){next(e);} };
