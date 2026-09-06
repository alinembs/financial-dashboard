// src/controllers/auth.controller.js
import * as authService from '../services/auth.service.js';
import { success, created, noContent } from '../utils/response.js';

export async function register(req, res, next) {
  try {
    const user = await authService.register(req.body);
    created(res, { message: 'User created successfully', user });
  } catch (e) { next(e); }
}
export async function login(req, res, next) {
  try {
    const data = await authService.login(req.body);
    success(res, { access_token: data.accessToken, refresh_token: data.refreshToken, user: data.user });
  } catch (e) { next(e); }
}
export async function refresh(req, res, next) {
  try {
    const tokens = await authService.refresh(req.body);
    success(res, { access_token: tokens.accessToken, refresh_token: tokens.refreshToken });
  } catch (e) { next(e); }
}
export async function logout(req, res, next) {
  try {
    await authService.logout(req.body);
    noContent(res);
  } catch (e) { next(e); }
}
export async function me(req, res, next) {
  try {
    const user = await authService.me(req.userId);
    success(res, user);
  } catch (e) { next(e); }
}
export async function changePassword(req, res, next) {
  try {
    await authService.changePassword(req.userId, req.body);
    success(res, { message: 'Password changed successfully' });
  } catch (e) { next(e); }
}