import { startIpn } from './service';

const ipn = await startIpn();
const shutdown = async () => {
  await ipn.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
