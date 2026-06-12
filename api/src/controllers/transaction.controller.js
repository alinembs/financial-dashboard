// src/controllers/transaction.controller.js
import * as svc from '../services/transaction.service.js';
import { success, created, noContent } from '../utils/response.js';

export const list   = async (req,res,next) => { try { success(res, await svc.listTransactions(req.userId, req.query)); } catch(e){next(e);} };
export const create = async (req,res,next) => { try { created(res, await svc.createTransaction(req.userId, req.body)); } catch(e){next(e);} };
export const update = async (req,res,next) => { try { success(res, await svc.updateTransaction(req.params.id, req.userId, req.body)); } catch(e){next(e);} };
export const remove = async (req,res,next) => { try { await svc.deleteTransaction(req.params.id, req.userId); noContent(res); } catch(e){next(e);} };
export const removeGroup = async (req,res,next) => { try { success(res, await svc.deleteInstallmentGroup(req.params.installment_group_id, req.userId)); } catch(e){next(e);} };