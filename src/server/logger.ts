// The evening runs on one VPS container: every line goes to stdout (docker
// logs) AND a small in-memory ring buffer the admin can pull at /admin/logs
// mid-party. Secrets passed to initLogger are scrubbed from every line —
// the shared password must never land in a log.

const CAPACITY = 400;

const lines: string[] = [];
let redactions: string[] = [];

const scrub = (text: string): string =>
  redactions.reduce((acc, secret) => (secret ? acc.split(secret).join('***') : acc), text);

const serialize = (data: unknown): string => {
  if (data === undefined) return '';
  if (typeof data === 'string') return data;
  try {
    return JSON.stringify(data);
  } catch {
    return '[unserializable]';
  }
};

const emit = (level: 'info' | 'error', message: string, data?: unknown): void => {
  const line = scrub(`${new Date().toISOString()} ${level} ${message} ${serialize(data)}`.trimEnd());
  lines.push(line);
  if (lines.length > CAPACITY) lines.shift();
  console.log(line);
};

/** Secrets that must never appear in a log line (called once at boot). */
export function initLogger(secrets: string[] = []): void {
  redactions = secrets.filter((secret) => secret.length > 0);
}

export function logInfo(message: string, data?: unknown): void {
  emit('info', message, data);
}

/** Errors keep their stack, trimmed to the origin frames — one line. */
export function logError(message: string, err?: unknown): void {
  const detail =
    err instanceof Error
      ? [err.message, ...(err.stack ?? '').split('\n').slice(1, 4)].join(' | ')
      : err === undefined
        ? ''
        : String(err);
  emit('error', message, detail);
}

export function recentLogLines(): string[] {
  return [...lines];
}

/** The admin UI's broom: empty the ring buffer (one marker line stays). */
export function clearLogLines(): void {
  lines.length = 0;
}
