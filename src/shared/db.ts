import pg from 'pg';
import type { Logger } from './logger';

export type Pool = pg.Pool;
export type PoolClient = pg.PoolClient;

export function createPool(connectionString: string, max = 10): Pool {
  const pool = new pg.Pool({ connectionString, max, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 10_000 });
  pool.on('error', (err) => console.error('postgres pool error', err.message));
  return pool;
}

export async function migrate(pool: Pool, service: string, sql: string, logger?: Logger): Promise<void> {
  // Schema changes run as the database owner; the application itself connects
  // as a restricted role that only holds DML on the objects it uses.
  const ownerUrl = process.env.MIGRATE_DATABASE_URL;
  if (ownerUrl) {
    const owner = new pg.Pool({ connectionString: ownerUrl, max: 1, connectionTimeoutMillis: 10_000 });
    try {
      await owner.query(sql);
    } finally {
      await owner.end().catch(() => undefined);
    }
  } else {
    await pool.query(sql);
  }
  logger?.info('schema ready', { service, as: ownerUrl ? 'owner' : 'app' });
}

export async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* connection already gone */
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function waitForDatabase(pool: Pool, attempts = 40, delayMs = 500): Promise<void> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      await pool.query('select 1');
      return;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('database not reachable');
}
