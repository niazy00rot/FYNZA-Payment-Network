import { startBank } from '../bank-core/service';

const bank = await startBank('bank-e');
const shutdown = async () => {
  await bank.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
