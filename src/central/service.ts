import type { AddressInfo } from 'node:net';
import { createPool, migrate, waitForDatabase } from '../shared/db';
import { createLogger } from '../shared/logger';
import { createCentralApp, closeCentralEvents } from './app';
import { NetworkClient } from './bankClient';
import { CENTRAL_SCHEMA, CENTRAL_SCHEMA_EXT, IDENTITY_SCHEMA } from './schema';
import { seedAdmin, seedCustomers } from './seed';
import type { BankId } from '../shared/config';
import { BANKS, BANK_IDS } from '../shared/config';

export interface StartedCentral {
  url: string;
  close: () => Promise<void>;
}

export interface CentralStartOptions {
  port?: number;
  databaseUrl?: string;
  internalKey?: string;
  bankUrls?: Record<BankId, string>;
  ipnUrl?: string;
  webDist?: string;
  seed?: boolean;
}

export async function startCentral(overrides: CentralStartOptions = {}): Promise<StartedCentral> {
  const logger = createLogger('central');
  const port = overrides.port ?? Number(process.env.PORT ?? 4000);
  const databaseUrl = overrides.databaseUrl ?? process.env.DATABASE_URL;
  const internalKey = overrides.internalKey ?? process.env.INTERNAL_API_KEY ?? 'dev-internal-key';
  const bankUrls: Record<BankId, string> =
    overrides.bankUrls ??
    (Object.fromEntries(
      BANK_IDS.map((id) => [id, process.env[BANKS[id].urlEnv] ?? `http://127.0.0.1:${BANKS[id].port}`]),
    ) as Record<BankId, string>);
  const ipnUrl = overrides.ipnUrl ?? process.env.IPN_URL ?? 'http://127.0.0.1:4100';
  if (!databaseUrl) throw new Error('central: DATABASE_URL is required');

  const pool = createPool(databaseUrl);
  await waitForDatabase(pool);
  await migrate(pool, 'central', CENTRAL_SCHEMA, logger);
  await migrate(pool, 'central-ext', CENTRAL_SCHEMA_EXT, logger);
  await migrate(pool, 'central-identity', IDENTITY_SCHEMA, logger);

  const network = new NetworkClient(bankUrls, ipnUrl, internalKey);
  // The admin comes first: funding the treasury is recorded under the
  // operator account, so it must exist before the customers are seeded.
  try {
    await seedAdmin(pool, logger);
  } catch (err) {
    logger.warn('تعذر تجهيز حساب الإدارة', { error: err instanceof Error ? err.message : String(err) });
  }
  const shouldSeed = overrides.seed ?? process.env.SEED_DEMO !== 'false';
  if (shouldSeed) {
    try {
      await seedCustomers(pool, network, logger);
    } catch (err) {
      logger.warn('تعذر تجهيز بيانات العرض', { error: err instanceof Error ? err.message : String(err) });
    }
  }

  const app = createCentralApp({ pool, network, logger, webDist: overrides.webDist });
  const server = app.listen(port);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  logger.info('الخادم المركزي يعمل', { url });

  return {
    url,
    close: async () => {
      closeCentralEvents();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pool.end();
    },
  };
}
