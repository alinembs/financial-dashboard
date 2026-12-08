/**
 * Cliente de dados do app — 100% offline sobre IndexedDB (Dexie).
 * Mantém a interface `api.get/post/put/patch/delete` para compatibilidade com
 * todas as telas, sem dependência de servidor ou login.
 */

import { createLocalApi } from "./localAdapter";

export const api = createLocalApi();

// Helpers legados mantidos como no-op para compatibilidade caso alguma tela antiga importe.
export const getApiUrl = (): string => "local://indexeddb";
export const getToken = (): string | null => "local";
export const getRefreshToken = (): string | null => null;
export const setToken = (_token: string): void => {};
export const setRefreshToken = (_token: string): void => {};
export const setTokens = (_accessToken: string, _refreshToken?: string | null): void => {};
export const clearTokens = (): void => {};
export const clearToken = clearTokens;
export const isTokenExpired = (): boolean => false;
export const tryRefreshTokens = async (): Promise<boolean> => true;
