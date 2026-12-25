import pino from 'pino';

import type { ServerOptions } from './options';

/** The file descriptor of stderr. stdout carries the protocol under the stdio transport. */
const standardError = 2;

/** The names of fields and headers whose value may be a credential. Too many match on purpose. */
const secretNamePattern = /auth|cookie|key|token|secret|password|credential|envs/i;

/**
 * Creates the server's logger.
 *
 * Each line is checked just before it is written, so no field, header or child logger can put a credential in the log.
 * The message itself is not checked: never build one from a value a client sent.
 *
 * @param options whether debug messages are logged, and how a line is written.
 * @param destination where the lines go: stderr unless given, written at once so none is lost at exit.
 */
export function createLogger(
  { isDebug, logFormat }: Pick<ServerOptions, 'isDebug' | 'logFormat'>,
  destination: pino.DestinationStream = pino.destination({ dest: standardError, sync: true }),
): pino.Logger {
  const level = isDebug ? 'debug' : 'info';
  const toText = logFormat === 'json' ? toJsonLine : toReadableLine;
  return pino({ level }, { write: (line) => destination.write(toText(readLine(line))) });
}

/** Reads a JSON log line, with the value of every field that may hold a credential taken out. */
function readLine(line: string): LogLine {
  return JSON.parse(line, (name: string, value: unknown) =>
    secretNamePattern.test(name) ? '[redacted]' : value,
  ) as LogLine;
}

function toJsonLine(line: LogLine): string {
  return `${JSON.stringify(line)}\n`;
}

/** Writes a log line as its time, level and message, then its other fields as JSON. */
function toReadableLine({ time, level, msg, pid: _pid, hostname: _hostname, ...fields }: LogLine): string {
  const label = (pino.levels.labels[level] ?? String(level)).toUpperCase();
  const details = Object.keys(fields).length === 0 ? '' : ` ${JSON.stringify(fields)}`;
  return `${new Date(time).toISOString()} ${label} ${msg ?? ''}${details}\n`;
}

/** What pino writes in a line, beside the fields a call adds. */
interface LogLine {
  time: number;
  level: number;
  msg?: string;
  pid?: number;
  hostname?: string;
}
