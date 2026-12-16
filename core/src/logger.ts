export type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const RANK: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };

export interface Logger {
  debug(...args: unknown[]): void;
  info(...args: unknown[]): void;
  warn(...args: unknown[]): void;
  error(...args: unknown[]): void;
  child(scope: string): Logger;
}

/** Journal minimal à niveaux, avec portée (ex. « forge:builder »). */
export function createLogger(scope = 'eco', level: LogLevel = 'info'): Logger {
  const min = RANK[level];
  const out = (lvl: Exclude<LogLevel, 'silent'>, args: unknown[]) => {
    if (RANK[lvl] < min) return;
    // eslint-disable-next-line no-console
    console[lvl](`[${scope}]`, ...args);
  };
  return {
    debug: (...a) => out('debug', a),
    info: (...a) => out('info', a),
    warn: (...a) => out('warn', a),
    error: (...a) => out('error', a),
    child: (sub) => createLogger(`${scope}:${sub}`, level),
  };
}
