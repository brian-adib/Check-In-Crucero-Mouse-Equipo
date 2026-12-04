import pg from 'pg';
import { env } from '../config/env.js';

const { Pool } = pg;

const isProduction = env.NODE_ENV === 'production' || !env.DATABASE_URL.includes('localhost');

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  ssl: isProduction ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000,
});

pool.on('error', (err) => {
  console.error('[PG POOL GUARD] Error en cliente inactivo de Neon:', err.message);
});

export const query = (text, params) => pool.query(text, params);