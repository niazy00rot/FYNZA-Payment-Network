import pg from 'pg';

const DATABASES = ['transec_central', 'transec_bank_a', 'transec_bank_b', 'transec_bank_c', 'transec_bank_d', 'transec_bank_e', 'transec_ipn'];

/**
 * Creates the six databases FYNZA needs (central server, five banks, IPN).
 * Usage: ADMIN_DATABASE_URL=postgres://user:pass@localhost:5432/postgres npx tsx scripts/create-databases.ts
 */
export async function createDatabases(adminUrl: string, log = console.log): Promise<void> {
  const client = new pg.Client({ connectionString: adminUrl });
  await client.connect();
  try {
    for (const name of DATABASES) {
      const exists = await client.query('select 1 from pg_database where datname = $1', [name]);
      if (exists.rowCount) {
        log(`= database ${name} already exists`);
        continue;
      }
      await client.query(`create database ${name}`);
      log(`+ created database ${name}`);
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1]?.endsWith('create-databases.ts')) {
  const adminUrl = process.env.ADMIN_DATABASE_URL ?? 'postgres://postgres:postgres@127.0.0.1:5432/postgres';
  createDatabases(adminUrl).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
