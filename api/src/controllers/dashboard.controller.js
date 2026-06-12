// src/controllers/dashboard.controller.js
import * as svc from '../services/dashboard.service.js';
import { success } from '../utils/response.js';

export const summary = async (req,res,next) => {
  try { success(res, await svc.getSummary(req.userId, req.query.month)); } catch(e){next(e);}
};