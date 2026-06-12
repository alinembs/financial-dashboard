import jwt from 'jsonwebtoken';
import { UnauthorizedError } from '../utils/errors.js';

/**
 * Middleware de autenticação via Bearer JWT.
 *
 * Lê o header:  Authorization: Bearer <access_token>
 * Verifica o token com JWT_SECRET e injeta o userId no request:
 *   req.userId  → string (UUID do usuário autenticado)
 *
 * Erros possíveis:
 *   401 — header ausente ou malformado
 *   401 — token expirado
 *   401 — token inválido (assinatura, formato, etc.)
 *
 * Uso nas rotas:
 *   router.use(authenticate);          // protege todas as rotas abaixo
 *   router.get('/me', authenticate, handler);  // protege rota individual
 */
export function authenticate(req, res, next) {
  const authHeader = req.headers['authorization'];

  // Verifica presença e formato "Bearer <token>"
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(
      new UnauthorizedError(
        'Missing or malformed Authorization header. Expected: "Bearer <token>"'
      )
    );
  }

  const token = authHeader.slice(7).trim(); // Remove "Bearer "

  if (!token) {
    return next(new UnauthorizedError('Token not provided'));
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);

    // Garante que o payload contém o subject (user id)
    if (!payload.sub) {
      return next(new UnauthorizedError('Token payload is missing subject (sub)'));
    }

    // Rejeita refresh tokens usados como access tokens
    if (payload.type === 'refresh') {
      return next(new UnauthorizedError('Refresh tokens cannot be used for API access'));
    }

    // Injeta o userId em todas as rotas subsequentes
    req.userId = payload.sub;

    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return next(
        new UnauthorizedError(`Token expired at ${new Date(err.expiredAt).toISOString()}`)
      );
    }
    if (err.name === 'JsonWebTokenError') {
      return next(new UnauthorizedError(`Invalid token: ${err.message}`));
    }
    if (err.name === 'NotBeforeError') {
      return next(new UnauthorizedError('Token not yet active'));
    }
    // Erro inesperado de verificação
    return next(new UnauthorizedError('Token verification failed'));
  }
}

/**
 * Middleware opcional: extrai userId se o token estiver presente,
 * mas NÃO bloqueia requisições sem token.
 * Útil para rotas semi-públicas (ex: visualizar perfil público).
 */
export function optionalAuthenticate(req, res, next) {
  const authHeader = req.headers['authorization'];

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    req.userId = null;
    return next();
  }

  const token = authHeader.slice(7).trim();

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = payload.sub ?? null;
  } catch {
    req.userId = null;
  }

  next();
}