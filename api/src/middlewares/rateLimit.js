import { rateLimit } from 'express-rate-limit';

/**
 * Limitador global leve — protege a API contra abuso genérico sem
 * impactar uso normal (300 req / 15min por IP).
 */
export const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});

/**
 * Limitador estrito para autenticação — mitiga brute-force em
 * /api/v1/auth/* (20 req / 15min por IP, resposta JSON).
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts, please try again later.' },
});

/**
 * Limitador extra-estrito para login — mitiga credential-stuffing e
 * força-bruta de senha (10 req / 15min por IP).
 * Aplicado SOBRE o authLimiter em /auth/login (defesa em camadas).
 * Login legítimo raramente passa de 2-3 tentativas; 10 dá margem para
 * erro de digitação sem abrir brecha para ataque automatizado.
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts, please try again later.' },
});
