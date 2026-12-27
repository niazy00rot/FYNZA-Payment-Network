type Level = 'debug' | 'info' | 'warn' | 'error';

const COLORS: Record<Level, string> = { debug: '\x1b[90m', info: '\x1b[36m', warn: '\x1b[33m', error: '\x1b[31m' };

export function createLogger(service: string) {
  const log = (level: Level, message: string, meta?: Record<string, unknown>) => {
    const time = new Date().toISOString().slice(11, 23);
    const tail = meta && Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
    const line = `${COLORS[level]}${time} [${service}] ${level.toUpperCase()}\x1b[0m ${message}${tail}`;
    if (level === 'error') console.error(line);
    else if (level === 'warn') console.warn(line);
    else console.log(line);
  };
  return {
    debug: (m: string, meta?: Record<string, unknown>) => log('debug', m, meta),
    info: (m: string, meta?: Record<string, unknown>) => log('info', m, meta),
    warn: (m: string, meta?: Record<string, unknown>) => log('warn', m, meta),
    error: (m: string, meta?: Record<string, unknown>) => log('error', m, meta),
  };
}

export type Logger = ReturnType<typeof createLogger>;
