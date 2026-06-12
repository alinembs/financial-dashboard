import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { query } from '../db/pool.js';
import { ConflictError, UnauthorizedError } from '../utils/errors.js';

const SALT_ROUNDS = 12;
const ACCESS_EXPIRES = '15m';
const REFRESH_EXPIRES = '7d';

// In-memory refresh token store (substitua por Redis em produção)
const refreshTokenStore = new Set();

function generateTokens(userId) {
  const accessToken = jwt.sign({ sub: userId }, process.env.JWT_SECRET, {
    expiresIn: ACCESS_EXPIRES,
  });
  const refreshToken = jwt.sign(
    { sub: userId, type: 'refresh' },
    process.env.JWT_REFRESH_SECRET,
    { expiresIn: REFRESH_EXPIRES }
  );
  return { accessToken, refreshToken };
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

  const tokens = generateTokens(user.id);
  refreshTokenStore.add(tokens.refreshToken);
  return { user: { id: user.id, email: user.email }, ...tokens };
}

export async function refresh({ refresh_token }) {
  if (!refreshTokenStore.has(refresh_token)) {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }
  let payload;
  try {
    payload = jwt.verify(refresh_token, process.env.JWT_REFRESH_SECRET);
  } catch {
    refreshTokenStore.delete(refresh_token);
    throw new UnauthorizedError('Invalid or expired refresh token');
  }
  if (payload.type !== 'refresh') throw new UnauthorizedError('Invalid token type');

  refreshTokenStore.delete(refresh_token);
  const tokens = generateTokens(payload.sub);
  refreshTokenStore.add(tokens.refreshToken);
  return tokens;
}

export function logout({ refresh_token }) {
  refreshTokenStore.delete(refresh_token);
}