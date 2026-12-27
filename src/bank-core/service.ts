import type { AddressInfo } from 'node:net';
import { BANKS, type BankId } from '../shared/config';
import { createPool, migrate, waitForDatabase } from '../shared/db';
import { createLogger } from '../shared/logger';
import { createBankApp } from './app';
import { BANK_SCHEMA } from './schema';

export interface StartedBank {
  bankId: BankId;
  url: string;
  close: () => Promise<void>;
}

export async function startBank(bankId: BankId, overrides: { port?: number; databaseUrl?: string; internalKey?: string } = {}): Promise<StartedBank> {
  const meta = BANKS[bankId];
  const logger = createLogger(meta.id);
  const port = overrides.port ?? Number(process.env.PORT ?? (bankId === 'bank-a' ? 4201 : 4202));
  const databaseUrl = overrides.databaseUrl ?? process.env.DATABASE_URL;
  const internalKey = overrides.internalKey ?? process.env.INTERNAL_API_KEY ?? 'dev-internal-key';
  if (!databaseUrl) throw new Error(`${bankId}: DATABASE_URL is required`);

  const pool = createPool(databaseUrl);
  await waitForDatabase(pool);
  await migrate(pool, bankId, BANK_SCHEMA, logger);

  const app = createBankApp({ bankId, bankName: meta.name, pool, internalKey, logger });
  const server = app.listen(port);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const actualPort = (server.address() as AddressInfo).port;
  const url = `http://127.0.0.1:${actualPort}`;
  logger.info(`${meta.name} يعمل`, { url });

  return {
    bankId,
    url,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pool.end();
    },
  };
}
