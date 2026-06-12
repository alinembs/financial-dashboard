// src/controllers/category.controller.js
import * as svc from '../services/category.service.js';
import { success, created, noContent } from '../utils/response.js';

export const list   = async (req,res,next) => { try { success(res, await svc.listCategories(req.userId)); } catch(e){next(e);} };
export const create = async (req,res,next) => { try { created(res, await svc.createCategory(req.userId, req.body)); } catch(e){next(e);} };
export const update = async (req,res,next) => { try { success(res, await svc.updateCategory(req.params.id, req.userId, req.body)); } catch(e){next(e);} };
export const remove = async (req,res,next) => { try { await svc.deleteCategory(req.params.id, req.userId); noContent(res); } catch(e){next(e);} };