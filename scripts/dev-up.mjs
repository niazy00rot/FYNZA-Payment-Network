#!/usr/bin/env node
/**
 * Starts the whole TranSec stack with one command.
 *   npm run demo  -> embedded PostgreSQL + the seven services + built React app
 *   npm run dev   -> same, plus Vite dev server with hot reload
 *   npm run start -> assumes PostgreSQL already exists (DATABASE_URL_* in .env)
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const noDb = args.includes('--no-db');
const dev = args.includes('--dev');

const PORTS = {
  central: Number(process.env.PORT ?? 4000),
  ipn: Number(process.env.IPN_PORT ?? 4100),
  bankA: Number(process.env.BANK_A_PORT ?? 4201),
  bankB: Number(process.env.BANK_B_PORT ?? 4202),
  bankC: Number(process.env.BANK_C_PORT ?? 4203),
  bankD: Number(process.env.BANK_D_PORT ?? 4204),
  bankE: Number(process.env.BANK_E_PORT ?? 4205),
  web: Number(process.env.WEB_PORT ?? 5173),
  postgres: Number(process.env.EMBEDDED_PG_PORT ?? 55432),
};

const DATABASES = ['transec_central', 'transec_bank_a', 'transec_bank_b', 'transec_bank_c', 'transec_bank_d', 'transec_bank_e', 'transec_ipn'];
const children = [];
let embedded;

function prefix(name, color) {
  return (chunk) => {
    const text = chunk.toString().trimEnd();
    if (!text) return;
    for (const line of text.split('\n')) process.stdout.write(`${color}[${name}]\x1b[0m ${line}\n`);
  };
}

function run(name, command, commandArgs, env, color = '\x1b[36m') {
  const child = spawn(command, commandArgs, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', prefix(name, color));
  child.stderr.on('data', prefix(name, color));
  child.on('exit', (code) => {
    if (code && code !== 0) console.error(`\x1b[31m[${name}] exited with code ${code}\x1b[0m`);
  });
  children.push(child);
  return child;
}

async function ensureEmbeddedPostgres() {
  const { default: EmbeddedPostgres } = await import('embedded-postgres');
  const dataDir = process.env.PG_DATA_DIR ?? path.join(root, '.data', 'postgres');
  mkdirSync(dataDir, { recursive: true });
  const firstRun = !existsSync(path.join(dataDir, 'PG_VERSION'));

  embedded = new EmbeddedPostgres({
    databaseDir: dataDir,
    user: 'transec',
    password: 'transec',
    port: PORTS.postgres,
    persistent: true,
  });

  if (firstRun) {
    console.log(`\x1b[36m[db]\x1b[0m initialising PostgreSQL data directory in ${dataDir}`);
    await embedded.initialise();
  }
  await embedded.start();

  const admin = new pg.Client({ connectionString: `postgres://transec:transec@127.0.0.1:${PORTS.postgres}/postgres` });
  await admin.connect();
  for (const name of DATABASES) {
    const exists = await admin.query('select 1 from pg_database where datname = $1', [name]);
    if (!exists.rowCount) {
      await admin.query(`create database ${name}`);
      console.log(`\x1b[36m[db]\x1b[0m created database ${name}`);
    }
  }
  await admin.end();
  console.log(`\x1b[36m[db]\x1b[0m PostgreSQL is ready on port ${PORTS.postgres}`);
}

function buildWebIfNeeded() {
  if (existsSync(path.join(root, 'web', 'dist', 'index.html'))) return;
  console.log('\x1b[36m[web]\x1b[0m building the React app for the first run...');
  const result = spawnSync(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', 'web/vite.config.ts'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (result.status !== 0) {
    console.error('\x1b[31m[web] build failed\x1b[0m');
    process.exit(1);
  }
}

async function main() {
  let urls;
  if (noDb) {
    if (!process.env.DATABASE_URL_CENTRAL || !process.env.DATABASE_URL_BANK_A || !process.env.DATABASE_URL_BANK_B || !process.env.DATABASE_URL_BANK_C || !process.env.DATABASE_URL_BANK_D || !process.env.DATABASE_URL_BANK_E) {
      console.error('DATABASE_URL_CENTRAL / DATABASE_URL_BANK_A / DATABASE_URL_BANK_B / DATABASE_URL_BANK_C / DATABASE_URL_BANK_D / DATABASE_URL_BANK_E are required with --no-db');
      process.exit(1);
    }
    urls = {
      central: process.env.DATABASE_URL_CENTRAL,
      bankA: process.env.DATABASE_URL_BANK_A,
      bankB: process.env.DATABASE_URL_BANK_B,
      bankC: process.env.DATABASE_URL_BANK_C,
      bankD: process.env.DATABASE_URL_BANK_D,
      bankE: process.env.DATABASE_URL_BANK_E,
      ipn: process.env.DATABASE_URL_IPN ?? process.env.DATABASE_URL_CENTRAL,
    };
  } else {
    await ensureEmbeddedPostgres();
    const base = `postgres://transec:transec@127.0.0.1:${PORTS.postgres}`;
    urls = { central: `${base}/transec_central`, bankA: `${base}/transec_bank_a`, bankB: `${base}/transec_bank_b`, bankC: `${base}/transec_bank_c`, bankD: `${base}/transec_bank_d`, bankE: `${base}/transec_bank_e`, ipn: `${base}/transec_ipn` };
  }

  buildWebIfNeeded();

  const internalKey = process.env.INTERNAL_API_KEY ?? 'dev-internal-key';
  const shared = {
    INTERNAL_API_KEY: internalKey,
    NODE_ENV: process.env.NODE_ENV ?? 'development',
  };

  run('bank-a', process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/bank-a/index.ts'], {
    ...shared,
    PORT: String(PORTS.bankA),
    DATABASE_URL: urls.bankA,
  }, '\x1b[35m');

  run('bank-b', process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/bank-b/index.ts'], {
    ...shared,
    PORT: String(PORTS.bankB),
    DATABASE_URL: urls.bankB,
  }, '\x1b[35m');

  run('bank-c', process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/bank-c/index.ts'], {
    ...shared,
    PORT: String(PORTS.bankC),
    DATABASE_URL: urls.bankC,
  }, '\x1b[35m');

  run('bank-d', process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/bank-d/index.ts'], {
    ...shared,
    PORT: String(PORTS.bankD),
    DATABASE_URL: urls.bankD,
  }, '\x1b[35m');

  run('bank-e', process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/bank-e/index.ts'], {
    ...shared,
    PORT: String(PORTS.bankE),
    DATABASE_URL: urls.bankE,
  }, '\x1b[35m');

  run('ipn', process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/ipn/index.ts'], {
    ...shared,
    PORT: String(PORTS.ipn),
    DATABASE_URL: urls.ipn,
    BANK_A_URL: `http://127.0.0.1:${PORTS.bankA}`,
    BANK_B_URL: `http://127.0.0.1:${PORTS.bankB}`,
    BANK_C_URL: `http://127.0.0.1:${PORTS.bankC}`,
    BANK_D_URL: `http://127.0.0.1:${PORTS.bankD}`,
    BANK_E_URL: `http://127.0.0.1:${PORTS.bankE}`,
  }, '\x1b[33m');

  for (let attempt = 0; attempt < 40; attempt++) {
    try {
      const [a, b, c, d, e, n] = await Promise.all([
        fetch(`http://127.0.0.1:${PORTS.bankA}/health`),
        fetch(`http://127.0.0.1:${PORTS.bankB}/health`),
        fetch(`http://127.0.0.1:${PORTS.bankC}/health`),
        fetch(`http://127.0.0.1:${PORTS.bankD}/health`),
        fetch(`http://127.0.0.1:${PORTS.bankE}/health`),
        fetch(`http://127.0.0.1:${PORTS.ipn}/health`),
      ]);
      if (a.ok && b.ok && c.ok && d.ok && e.ok && n.ok) break;
    } catch {
      /* services are still starting */
    }
    await new Promise((r) => setTimeout(r, 500));
  }

  run('central', process.execPath, ['node_modules/tsx/dist/cli.mjs', 'src/central/index.ts'], {
    ...shared,
    PORT: String(PORTS.central),
    DATABASE_URL: urls.central,
    BANK_A_URL: `http://127.0.0.1:${PORTS.bankA}`,
    BANK_B_URL: `http://127.0.0.1:${PORTS.bankB}`,
    BANK_C_URL: `http://127.0.0.1:${PORTS.bankC}`,
    BANK_D_URL: `http://127.0.0.1:${PORTS.bankD}`,
    BANK_E_URL: `http://127.0.0.1:${PORTS.bankE}`,
    IPN_URL: `http://127.0.0.1:${PORTS.ipn}`,
    SEED_DEMO: process.env.SEED_DEMO ?? 'true',
    DEMO_MODE: process.env.DEMO_MODE ?? 'true',
  }, '\x1b[32m');

  if (dev) {
    run('vite', process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'web/vite.config.ts'], {
      WEB_PORT: String(PORTS.web),
      API_URL: `http://127.0.0.1:${PORTS.central}`,
    }, '\x1b[34m');
  }

  await new Promise((r) => setTimeout(r, 1200));
  console.log('');
  console.log('\x1b[1m  TranSec is starting up\x1b[0m');
  console.log(`  app      ->  ${dev ? `http://localhost:${PORTS.web}` : `http://localhost:${PORTS.central}`}`);
  console.log(`  central  ->  http://localhost:${PORTS.central}/health`);
  console.log(`  ipn      ->  http://localhost:${PORTS.ipn}/health`);
  console.log(`  bank A   ->  http://localhost:${PORTS.bankA}/health`);
  console.log(`  bank B   ->  http://localhost:${PORTS.bankB}/health`);
  console.log(`  bank C   ->  http://localhost:${PORTS.bankC}/health`);
  console.log(`  bank D   ->  http://localhost:${PORTS.bankD}/health`);
  console.log(`  bank E   ->  http://localhost:${PORTS.bankE}/health`);
  console.log('');
  console.log('  demo login: 01000000000 / Fynza#2026');
  console.log('');
}

async function shutdown() {
  for (const child of children) {
    if (!child.killed) child.kill('SIGTERM');
  }
  if (embedded) {
    try {
      await embedded.stop();
    } catch {
      /* already stopped */
    }
  }
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch((err) => {
  console.error(err);
  shutdown();
});
