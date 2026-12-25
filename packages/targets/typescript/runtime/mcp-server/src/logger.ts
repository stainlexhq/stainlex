import pino from 'pino';

import type { ServerOptions } from './options';

/** The file descriptor of stderr. stdout carries the protocol under the stdio transport. */
const standardError = 2;

/** The words that mark the name of a field, a header or a parameter as a credential's. Too many match on purpose. */
const secretWords = ['auth', 'cookie', 'key', 'token', 'secret', 'password', 'credential', 'envs'];

const redacted = '[redacted]';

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

/** Creates the reader of a JSON log line, which takes the credentials out. */
function createLineReader(credentialNames: readonly string[]): (line: string) => LogLine {
  const words = [...secretWords, ...credentialNames]
    .map((word) => word.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'))
    .join('|');
  const secretName = new RegExp(words, 'i');
  // A name, then `=` or `:`, then its value: a scheme and a token, a quoted text, or the text up to a separator.
  const namedSecret = new RegExp(
    `([\\w-]*(?:${words})[\\w-]*["']?\\s*[=:]\\s*)` +
      `(?:(?:Bearer|Basic)\\s+[^\\s"',;&]+|"(?:[^"\\\\]|\\\\.)*"|'[^']*'|[^\\s"',;&]+)`,
    'gi',
  );
  const cleanText = (text: string): string => {
    // A JSON body is read as fields, so that a credential made of several values is taken out whole.
    if (/^\s*[{[]/.test(text)) {
      try {
        return JSON.stringify(readJson(text));
      } catch {
        // It only looks like JSON, or was cut short.
      }
    }
    return text.replace(namedSecret, `$1${redacted}`).replace(/\/\/[^/\s@]+@/g, `//${redacted}@`);
  };
  // Raw headers are one list, each name followed by its value.
  const cleanList = (list: readonly unknown[]): unknown[] =>
    list.map((item, index) => {
      const name = index % 2 === 1 ? list[index - 1] : undefined;
      return typeof name === 'string' && secretName.test(name) ? redacted : item;
    });
  const readJson = (text: string): unknown =>
    JSON.parse(text, (name: string, value: unknown) => {
      if (secretName.test(name)) {
        return redacted;
      }
      if (typeof value === 'string') {
        return cleanText(value);
      }
      return Array.isArray(value) ? cleanList(value) : value;
    });
  return (line) => readJson(line) as LogLine;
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
