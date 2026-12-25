import pino from 'pino';

import type { ServerOptions } from './options';

/** The file descriptor of stderr. stdout carries the protocol under the stdio transport. */
const standardError = 2;

/**
 * Creates the server's logger.
 *
 * @param options whether debug messages are logged, and how a line is written.
 * @param destination where the lines go: stderr unless given, written at once so none is lost at exit.
 */
export function createLogger(
  { isDebug, logFormat }: Pick<ServerOptions, 'isDebug' | 'logFormat'>,
  destination: pino.DestinationStream = pino.destination({ dest: standardError, sync: true }),
): pino.Logger {
  const level = isDebug ? 'debug' : 'info';
  return logFormat === 'json' ?
      pino({ level }, destination)
    : pino({ level }, { write: (line) => destination.write(toReadableLine(line)) });
}

/** Rewrites a JSON log line as its time, level and message, then its other fields as JSON. */
function toReadableLine(line: string): string {
  const { time, level, msg, pid: _pid, hostname: _hostname, ...fields } = JSON.parse(line) as LogLine;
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
