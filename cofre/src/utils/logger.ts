const SENSITIVE_KEY_PATTERN =
  /(password|passwd|secret|token|authorization|cookie|set-cookie|apikey|api_key|privatekey|private_key|creditcard|cardnumber|cvv|cpf|cnpj|ssn|otp|pin|encryptionkey|masterkey|credential)/i;

const REDACTED = '[REDACTED]';

export function redactValue(value: unknown, depth = 0): unknown {
  if (depth > 6) {
    return '[TRUNCATED]';
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        output[key] = REDACTED;
      } else {
        output[key] = redactValue(val, depth + 1);
      }
    }
    return output;
  }
  return String(value);
}

export type LogLevel = 'info' | 'warn' | 'error';

export interface LogEntry {
  level: LogLevel;
  message: string;
  requestId?: string;
  userId?: string;
  action?: string;
  resourceId?: string;
  statusCode?: number;
  latencyMs?: number;
  errorCode?: string;
  meta?: Record<string, unknown>;
}

export function writeLog(entry: LogEntry): void {
  if (process.env.APP_ENV === 'test' || process.env.VITEST === 'true') {
    return;
  }
  const safePayload = redactValue({
    timestamp: new Date().toISOString(),
    ...entry,
  });
  const serialized = `${JSON.stringify(safePayload)}\n`;
  if (entry.level === 'error') {
    process.stderr.write(serialized);
  } else {
    process.stdout.write(serialized);
  }
}

export const logger = {
  info: (entry: Omit<LogEntry, 'level'>) => writeLog({ level: 'info', ...entry }),
  warn: (entry: Omit<LogEntry, 'level'>) => writeLog({ level: 'warn', ...entry }),
  error: (entry: Omit<LogEntry, 'level'>) => writeLog({ level: 'error', ...entry }),
};
