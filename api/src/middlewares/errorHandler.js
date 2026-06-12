import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';

/**
 * Middleware de tratamento de erros centralizado.
 * Deve ser registrado DEPOIS de todas as rotas no server.js:
 *
 *   app.use(errorHandler);
 *
 * Mapeamento de erros:
 *   ZodError          → 400  Validation error  + lista de campos
 *   AppError (e subclasses) → statusCode definido na classe
 *   PG unique violation (23505) → 409 Conflict
 *   PG foreign key (23503)      → 400 Bad Request
 *   PG check constraint (23514) → 400 Bad Request
 *   PG not null (23502)         → 400 Bad Request
 *   JWT errors                  → 401 Unauthorized
 *   Qualquer outro              → 500 Internal Server Error
 */
export function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  // ── Zod validation errors ──────────────────────────────────
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation error',
      details: err.errors.map((issue) => ({
        field:   issue.path.join('.') || 'body',
        message: issue.message,
        code:    issue.code,
      })),
    });
  }

  // ── Erros de aplicação conhecidos (AppError e subclasses) ──
  if (err instanceof AppError) {
    const body = { error: err.message };
    if (err.details != null) body.details = err.details;
    return res.status(err.statusCode).json(body);
  }

  // ── Erros específicos do PostgreSQL ───────────────────────
  if (err.code) {
    switch (err.code) {
      case '23505': // unique_violation
        return res.status(409).json({
          error: 'Record already exists',
          details: err.detail ?? null,
        });

      case '23503': // foreign_key_violation
        return res.status(400).json({
          error: 'Related record not found',
          details: err.detail ?? null,
        });

      case '23514': // check_violation
        return res.status(400).json({
          error: 'Value does not satisfy constraint',
          details: err.detail ?? err.message,
        });

      case '23502': // not_null_violation
        return res.status(400).json({
          error: `Field "${err.column}" is required`,
          details: err.detail ?? null,
        });

      case '22P02': // invalid_text_representation (ex: UUID inválido)
        return res.status(400).json({
          error: 'Invalid format for the provided value',
          details: err.message,
        });

      case '42P01': // undefined_table
        console.error('[DB] Table does not exist:', err.message);
        return res.status(500).json({ error: 'Database schema error' });

      default:
        break;
    }
  }

  // ── Erros de JWT (caso cheguem até aqui sem serem capturados) ──
  if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  // ── Erros de parsing de JSON no body ──────────────────────
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON in request body' });
  }

  // ── Fallback: erro não tratado ─────────────────────────────
  // Nunca expõe detalhes internos em produção
  console.error('[UNHANDLED ERROR]', {
    method:  req.method,
    url:     req.originalUrl,
    message: err.message,
    stack:   err.stack,
  });

  const isDev = process.env.NODE_ENV !== 'production';
  return res.status(500).json({
    error: 'Internal server error',
    ...(isDev && { details: err.message, stack: err.stack }),
  });
}