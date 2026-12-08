import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pool } from './db/pool.js';
import router from './routes/index.js';
import { errorHandler } from './middlewares/errorHandler.js';
import { authLimiter, globalLimiter, loginLimiter } from './middlewares/rateLimit.js';

const app = express();
const PORT = process.env.PORT || 3001;

// Desabilita header X-Powered-By (helmet também remove, redundância intencional)
app.disable('x-powered-by');

// Necessário atrás de reverse proxy (compose/nginx) para rate-limit por IP correto
app.set('trust proxy', 1);

// Headers de segurança — API JSON: CSP desativado (sem conteúdo HTML servido)
app.use(helmet({ contentSecurityPolicy: false }));

// CORS whitelist estrita: split + trim + filter empty; '*' com credentials é
// inválido pelos browsers → rejeitado e falha fechada (nega cross-origin).
const allowedOrigins = (process.env.CORS_ORIGIN || '')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

if (allowedOrigins.includes('*')) {
  console.warn('[API] CORS_ORIGIN="*" é incompatível com credentials:true — negando cross-origin (fail closed). Configure origens explícitas.');
  allowedOrigins.length = 0;
}

app.use(cors({
  origin: (origin, callback) => {
    // Requisições sem Origin (curl, healthcheck, server-to-server): permite
    if (!origin) return callback(null, true);
    if (allowedOrigins.includes(origin)) return callback(null, true);
    return callback(null, false);
  },
  credentials: true,
}));
app.use(express.json({ limit: '100kb' }));

// Rate-limit global leve + estrito em auth (antes das rotas)
// Camadas: global (300/15min) → auth (20/15min em /auth/*) → login (10/15min).
// Login legítimo usa 1-3 tentativas; ataque automatizado bate no teto de 10.
app.use(globalLimiter);
app.use('/api/v1/auth/', authLimiter);
app.use('/api/v1/auth/login', loginLimiter);
app.use('/api/v1/auth/register', loginLimiter);

// Health check
app.get('/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'connected', timestamp: new Date().toISOString() });
  } catch {
    res.status(503).json({ status: 'error', db: 'disconnected' });
  }
});

app.use('/api/v1', router);

// 404
app.use((_req, res) => res.status(404).json({ error: 'Route not found' }));

// Error handler (deve ser o último)
app.use(errorHandler);

app.listen(PORT, () => {
  console.log(`[API] Server running on http://0.0.0.0:${PORT}`);
  console.log(`[API] Environment: ${process.env.NODE_ENV || 'development'}`);
});
