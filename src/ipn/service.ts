import type { AddressInfo } from 'node:net';
import type { BankId } from '../shared/config';
import { BANKS, BANK_IDS } from '../shared/config';
import { createPool, migrate, waitForDatabase } from '../shared/db';
import { createLogger } from '../shared/logger';
import { createIpnApp } from './app';
import { IPN_SCHEMA } from './schema';

export interface StartedIpn {
  url: string;
  close: () => Promise<void>;
}

export async function startIpn(
  overrides: { port?: number; databaseUrl?: string; internalKey?: string; bankUrls?: Record<BankId, string> } = {},
): Promise<StartedIpn> {
  const logger = createLogger('ipn');
  const port = overrides.port ?? Number(process.env.PORT ?? 4100);
  const databaseUrl = overrides.databaseUrl ?? process.env.DATABASE_URL;
  const internalKey = overrides.internalKey ?? process.env.INTERNAL_API_KEY ?? 'dev-internal-key';
  if (!databaseUrl) throw new Error('ipn: DATABASE_URL is required');

  const bankUrls: Record<BankId, string> =
    overrides.bankUrls ??
    (Object.fromEntries(
      BANK_IDS.map((id) => [id, process.env[BANKS[id].urlEnv] ?? `http://127.0.0.1:${BANKS[id].port}`]),
    ) as Record<BankId, string>);

  const pool = createPool(databaseUrl);
  await waitForDatabase(pool);
  await migrate(pool, 'ipn', IPN_SCHEMA, logger);

  const app = createIpnApp({ pool, internalKey, bankUrls, logger });
  const server = app.listen(port);
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  logger.info('شبكة المدفوعات اللحظية تعمل', { url });

  return {
    url,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await pool.end();
    },
  };
}
