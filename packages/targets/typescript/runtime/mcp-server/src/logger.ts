import pino from 'pino';

import { createLineReader, type LogLine } from './log-redaction';
import type { ServerOptions } from './options';

/** The file descriptor of stderr. stdout carries the protocol under the stdio transport. */
const standardError = 2;

/** What a logger is created with. */
export interface LoggerOptions extends Pick<ServerOptions, 'isDebug' | 'logFormat'> {
  /** The names of the API's credentials, for one no general word marks. */
  credentialNames?: readonly string[];
}

/**
 * Creates the server's logger.
 *
 * Each line is checked just before it is written, whichever logger wrote it. The value of every field whose name looks
 * like a credential's is taken out, and so is one a text names: in a URL's query, a header line or list, a body, or a
 * message. Names are all it goes by, so a credential that stands alone in a text is not found: do not log one.
 *
 * @param options whether debug messages are logged, how a line is written, and the API's credential names.
 * @param destination where the lines go: stderr unless given, written at once so none is lost at exit.
 */
export function createLogger(
  { isDebug, logFormat, credentialNames = [] }: LoggerOptions,
  destination: pino.DestinationStream = pino.destination({ dest: standardError, sync: true }),
): pino.Logger {
  const level = isDebug ? 'debug' : 'info';
  const readLine = createLineReader(credentialNames);
  const toText = logFormat === 'json' ? toJsonLine : toReadableLine;
  return pino({ level }, { write: (line) => destination.write(toText(readLine(line))) });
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
