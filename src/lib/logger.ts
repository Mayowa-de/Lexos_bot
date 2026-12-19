import { env, type LogLevel } from '../config/env.js'

const RANK: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
}

function formatExtra(extra: unknown): string {
  if (extra == null) return ''
  if (extra instanceof Error) return ` ${extra.stack || extra.message}`
  try {
    return ` ${JSON.stringify(extra)}`
  } catch {
    return ' [unserializable]'
  }
}

function write(level: LogLevel, scope: string, message: string, extra?: unknown): void {
  if (RANK[level] < RANK[env.logLevel]) return
  const line = `${new Date().toISOString()} ${level.toUpperCase()} [${scope}] ${message}${formatExtra(extra)}`
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.log(line)
}

export function createLogger(scope: string) {
  return {
    debug: (message: string, extra?: unknown) => write('debug', scope, message, extra),
    info: (message: string, extra?: unknown) => write('info', scope, message, extra),
    warn: (message: string, extra?: unknown) => write('warn', scope, message, extra),
    error: (message: string, extra?: unknown) => write('error', scope, message, extra),
  }
}
