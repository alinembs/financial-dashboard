import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'crypto';
import { query, withTransaction } from '../db/pool.js';
import { ConflictError, NotFoundError, UnauthorizedError } from '../utils/errors.js';

const SALT_ROUNDS = 12;
const ACCESS_EXPIRES = '15m';
const REFRESH_EXPIRES = '7d';
const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7d — deve acompanhar REFRESH_EXPIRES

/**
 * Assina o par de tokens para um usuário.
 * @param {string} userId - UUID do usuário (sub)
 * @param {string} [jti] - JTI do refresh token (gerado se omitido)
 * @returns {{ accessToken: string, refreshToken: string, jti: string, expiresAt: Date }}
 */
function signTokens(userId, jti = randomUUID()) {
  const accessToken = jwt.sign({ sub: userId }, process.env.JWT_SECRET, {
    expiresIn: ACCESS_EXPIRES,
  });
  const refreshToken = jwt.sign(
    { sub: userId, type: 'refresh', jti },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: REFRESH_EXPIRES }
  );
  return { accessToken, refreshToken, jti, expiresAt: new Date(Date.now() + REFRESH_TTL_MS) };
}

/**
 * Persiste um refresh token. Aceita `query` ou `client.query` (dentro de tx).
 * @param {(text: string, params?: any[]) => Promise<any>} executor
 */
async function persistRefresh(executor, userId, jti, expiresAt) {
  await executor(
    `INSERT INTO refresh_tokens (user_id, jti, expires_at)
     VALUES ($1, $2, $3)`,
    [userId, jti, expiresAt.toISOString()]
  );
}

export async function register({ email, password }) {
  const exists = await query('SELECT id FROM users WHERE email = $1', [email]);
  if (exists.rows.length > 0) throw new ConflictError('Email already registered');

  const password_hash = await bcrypt.hash(password, SALT_ROUNDS);
  const result = await query(
    'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, created_at',
    [email, password_hash]
  );
  return result.rows[0];
}

export async function login({ email, password }) {
  const result = await query('SELECT id, email, password_hash FROM users WHERE email = $1', [email]);
  const user = result.rows[0];
  if (!user) throw new UnauthorizedError('Invalid credentials');

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) throw new UnauthorizedError('Invalid credentials');

  const { accessToken, refreshToken, jti, expiresAt } = signTokens(user.id);
  await persistRefresh(query, user.id, jti, expiresAt);
  return { user: { id: user.id, email: user.email }, accessToken, refreshToken };
}

export async function refresh({ refresh_token }) {
  if (!refresh_token) throw new UnauthorizedError('Invalid or expired refresh token');

  let payload;
  try {
    payload = jwt.verify(refresh_token, process.env.JWT_REFRESH_SECRET);
  } catch {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }
  if (payload.type !== 'refresh' || !payload.jti) {
    throw new UnauthorizedError('Invalid token type');
  }

  return withTransaction(async (client) => {
    const found = await client.query(
      `SELECT id, user_id, jti, expires_at, revoked
       FROM refresh_tokens WHERE jti = $1 FOR UPDATE`,
      [payload.jti]
    );
    const row = found.rows[0];
    // Token desconhecido (nunca emitido ou já limpo) ou com sub divergente
    if (!row || row.user_id !== payload.sub) {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }
    // Reuso de token rotacionado ou expirado → nega (rotação one-time-use)
    if (row.revoked || new Date(row.expires_at).getTime() <= Date.now()) {
      if (!row.revoked) {
        await client.query(`UPDATE refresh_tokens SET revoked = TRUE WHERE jti = $1`, [payload.jti]);
      }
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    // Revoga o antigo (rotate) e emite o novo par na mesma tx
    await client.query(`UPDATE refresh_tokens SET revoked = TRUE WHERE jti = $1`, [payload.jti]);
    const { accessToken, refreshToken, jti, expiresAt } = signTokens(row.user_id);
    await persistRefresh(client.query.bind(client), row.user_id, jti, expiresAt);
    return { accessToken, refreshToken };
  });
}

/**
 * Logout idempotente: marca o refresh como revogado.
 * Nunca lança para token desconhecido/malformado (paridade com o Set anterior).
 * @param {{ refresh_token?: string }} param0
 */
export async function logout({ refresh_token }) {
  if (!refresh_token) return;
  // Tenta extrair o jti mesmo de token expirado (verify falha, decode não)
  let jti = null;
  try {
    const payload = jwt.verify(refresh_token, process.env.JWT_REFRESH_SECRET);
    jti = payload?.jti ?? null;
  } catch {
    const decoded = jwt.decode(refresh_token);
    jti = decoded && typeof decoded === 'object' ? (decoded.jti ?? null) : null;
  }
  if (!jti) return;
  await query(`UPDATE refresh_tokens SET revoked = TRUE WHERE jti = $1`, [jti]);
}

/**
 * Perfil do usuário autenticado (para a página de Configurações).
 * @param {string} userId - UUID do usuário (req.userId)
 */
export async function me(userId) {
  const result = await query(
    'SELECT id, email, created_at FROM users WHERE id = $1',
    [userId]
  );
  const user = result.rows[0];
  if (!user) throw new NotFoundError('User');
  return user;
}

/**
 * Troca de senha: exige a senha atual, grava o novo hash e revoga
 * TODOS os refresh tokens do usuário (outros dispositivos caem no
 * próximo refresh; access tokens vivos expiram em até 15 min).
 * @param {string} userId
 * @param {{ current_password: string, new_password: string }} param0
 */
export async function changePassword(userId, { current_password, new_password }) {
  const result = await query(
    'SELECT id, password_hash FROM users WHERE id = $1',
    [userId]
  );
  const user = result.rows[0];
  if (!user) throw new NotFoundError('User');

  const valid = await bcrypt.compare(current_password, user.password_hash);
  if (!valid) throw new UnauthorizedError('Current password is incorrect');

  const password_hash = await bcrypt.hash(new_password, SALT_ROUNDS);
  await withTransaction(async (client) => {
    await client.query('UPDATE users SET password_hash = $1 WHERE id = $2', [password_hash, userId]);
    await client.query('UPDATE refresh_tokens SET revoked = TRUE WHERE user_id = $1', [userId]);
  });
}
