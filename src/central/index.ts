import { startCentral } from './service';

const central = await startCentral();
const shutdown = async () => {
  await central.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
