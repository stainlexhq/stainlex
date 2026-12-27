/** The words that mark the name of a field, a header or a parameter as a credential's. Too many match on purpose. */
const secretWords = [
  'auth',
  'cookie',
  'key',
  'token',
  'secret',
  'password',
  'credential',
  'envs',
  'client-permissions',
];

const redacted = '[redacted]';

/** What pino writes in a line, beside the fields a call adds. */
export interface LogLine {
  time: number;
  level: number;
  msg?: string;
  pid?: number;
  hostname?: string;
}

/** The names of the headers whose value is the rest of the line: its parts are named by nothing here. */
const wholeLineName = /authorization|cookie/i;

/**
 * A name, then `=` or `:`. It is searched only from where a name starts, so that a long word is read once and not again
 * from each of its characters.
 */
const nameBeforeValue = /(?<![^\s"'=:;,&?\\/])([^\s"'=:;,&?\\/]+)["']?\s*[=:]\s*/g;

/** A value: a scheme and a token, a quoted text even when its end is missing, or the text up to a separator. */
const valueText = /(?:Bearer|Basic)\s+[^\s"',;&]+|"(?:[^"\\]|\\[^])*["\\]?|'[^']*'?|[^\s"',;&]+/iy;

const restOfLine = /[^\r\n]*/y;

/**
 * Creates the reader of a JSON log line, which takes the credentials out. Its time grows only with the line's length,
 * because a client or the API decides much of what a line holds.
 */
export function createLineReader(credentialNames: readonly string[]): (line: string) => LogLine {
  const words = [...secretWords, ...credentialNames]
    .map((word) => word.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'))
    .join('|');
  const secretName = new RegExp(words, 'i');
  const cleanText = (text: string): string => {
    // A JSON body is read as fields, so that a credential made of several values is taken out whole.
    if (/^\s*[{[]/.test(text)) {
      try {
        return JSON.stringify(readJson(text));
      } catch {
        // It only looks like JSON, or was cut short.
      }
    }
    return cleanNamedValues(text, secretName).replace(/\/\/[^/\s@]+@/g, `//${redacted}@`);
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

/** Takes out each value that follows a credential's name in a text. */
function cleanNamedValues(text: string, secretName: RegExp): string {
  const parts: string[] = [];
  let end = 0;
  nameBeforeValue.lastIndex = 0;
  for (let found = nameBeforeValue.exec(text); found !== null; found = nameBeforeValue.exec(text)) {
    const [, name = ''] = found;
    if (!secretName.test(name)) {
      continue;
    }
    const start = nameBeforeValue.lastIndex;
    const value = wholeLineName.test(name) ? restOfLine : valueText;
    value.lastIndex = start;
    if (value.test(text) && value.lastIndex > start) {
      parts.push(text.slice(end, start), redacted);
      end = value.lastIndex;
      nameBeforeValue.lastIndex = end;
    }
  }
  return [...parts, text.slice(end)].join('');
}
