import pg from 'pg';
import 'dotenv/config';

const { Pool } = pg;

/**
 * Pool de conexões PostgreSQL.
 *
 * Configuração via variável DATABASE_URL:
 *   postgresql://user:password@host:5432/dbname
 *
 * Ajuste de pool recomendado para produção:
 *   max            — máximo de conexões simultâneas (padrão: 20)
 *   idleTimeoutMillis — tempo até fechar conexão ociosa (padrão: 30 s)
 *   connectionTimeoutMillis — tempo máximo para obter conexão (padrão: 5 s)
 */
export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: Number(process.env.DB_POOL_MAX) || 20,
  idleTimeoutMillis: Number(process.env.DB_IDLE_TIMEOUT) || 30_000,
  connectionTimeoutMillis: Number(process.env.DB_CONN_TIMEOUT) || 5_000,
  // SSL em produção (Railway, Render, Neon, etc.)
  ssl: process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

pool.on('connect', () => {
  if (process.env.NODE_ENV !== 'production') {
    console.debug('[DB] New client connected to pool');
  }
});

pool.on('error', (err) => {
  console.error('[DB] Unexpected error on idle client:', err.message);
  // Não encerra o processo — o pool tenta reconectar automaticamente
});

/**
 * Executa uma query parametrizada.
 *
 * @param {string}   text   - SQL com placeholders $1, $2, …
 * @param {any[]}    [params] - Valores dos placeholders
 * @returns {Promise<pg.QueryResult>}
 *
 * @example
 * const { rows } = await query(
 *   'SELECT * FROM users WHERE id = $1',
 *   [userId]
 * );
 */
export async function query(text, params) {
  const start = Date.now();
  try {
    const result = await pool.query(text, params);
    const duration = Date.now() - start;

    if (process.env.NODE_ENV === 'development') {
      // Log resumido: primeiros 120 chars do SQL + tempo + linhas afetadas
      const preview = text.replace(/\s+/g, ' ').trim().slice(0, 120);
      console.debug(`[DB] (${duration}ms) rows=${result.rowCount} » ${preview}`);
    }

    return result;
  } catch (err) {
    const duration = Date.now() - start;
    console.error(`[DB] Query error (${duration}ms):`, err.message);
    throw err;
  }
}

/**
 * Obtém um cliente dedicado do pool para uso em transações manuais.
 * ⚠️  SEMPRE chame client.release() no finally!
 *
 * @returns {Promise<pg.PoolClient>}
 *
 * @example
 * const client = await getClient();
 * try {
 *   await client.query('BEGIN');
 *   await client.query('INSERT INTO ...', [...]);
 *   await client.query('COMMIT');
 * } catch (err) {
 *   await client.query('ROLLBACK');
 *   throw err;
 * } finally {
 *   client.release();
 * }
 */
export async function getClient() {
  return pool.connect();
}

/**
 * Executa um bloco de código dentro de uma transação PostgreSQL.
 * Faz COMMIT em caso de sucesso e ROLLBACK automático em caso de erro.
 *
 * @template T
 * @param {(client: pg.PoolClient) => Promise<T>} fn
 * @returns {Promise<T>}
 *
 * @example
 * const result = await withTransaction(async (client) => {
 *   const { rows } = await client.query('INSERT INTO ... RETURNING *', [...]);
 *   await client.query('UPDATE ...', [...]);
 *   return rows[0];
 * });
 */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Verifica se o banco está acessível.
 * Usado no health check da API.
 *
 * @returns {Promise<boolean>}
 */
export async function checkConnection() {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch {
    return false;
  }
}