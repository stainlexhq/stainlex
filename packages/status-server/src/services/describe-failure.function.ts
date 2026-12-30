import { DomainException } from '@stainlex/diagnostics';

/** The start of a line of a stack that says where a call was. */
const frameStartPattern = /^\s+at /u;

/** What a stack writes before the name of a function. */
const wordsBeforeName: readonly string[] = ['async', 'new'];

/**
 * Finds where in stainlex an error came from, in the part of its stack that is after its text.
 *
 * @returns such as `FeedReader.read (cli.js:210)`; `null` when the stack does not say, or when the text was changed since, so
 *   that nobody can tell where the stack's copy of it ends.
 */
function findPlace({ message, stack = '' }: Error): string | null {
  const textStart = stack.indexOf(message);
  if (textStart === -1) {
    return null;
  }
  const lines = stack.slice(textStart + message.length).split('\n');
  const own = lines.find((line) => isOwnFrame(line) && readFileAndLine(line) !== null);
  if (own === undefined) {
    return null;
  }
  const [functionName, file] = [readFunctionName(own), readFileAndLine(own) ?? ''];
  return functionName === null ? file : `${functionName} (${file})`;
}

/** @returns whether a line is in stainlex, which npm itself installs into a folder `node_modules`. */
function isOwnFrame(line: string): boolean {
  if (!frameStartPattern.test(line) || line.includes('node:')) {
    return false;
  }
  const packages = line.split(/node_modules[\\/]/u).slice(1);
  return packages.at(-1)?.startsWith('@stainlex') ?? true;
}

/**
 * Reads the end of a line of a stack, `…/cli.js:210:7)`, by its colons. A pattern that looks for a name before the first of
 * them would read a long name again from each of its letters (CodeQL `js/polynomial-redos`).
 *
 * @returns the file's name with its line, such as `cli.js:210`; `null` when the line does not end so.
 */
function readFileAndLine(line: string): string | null {
  const parts = (line.endsWith(')') ? line.slice(0, -1) : line).split(':');
  const [path = '', row = '', column = ''] = parts.slice(-3);
  const name = path.split(/[^\w.-]/u).at(-1) ?? '';
  const isPlace = name !== '' && [row, column].every((number) => /^\d+$/u.test(number));
  return isPlace ? `${name}:${row}` : null;
}

/** @returns the function a line of a stack names before its file in brackets; `null` when it names none. */
function readFunctionName(line: string): string | null {
  const words = line
    .slice(0, line.lastIndexOf('(') + 1)
    .trimStart()
    .split(' ')
    .slice(1);
  const name = words.find((word) => !wordsBeforeName.includes(word)) ?? '';
  return /^[\w$.<>#]+$/u.test(name) ? name : null;
}

/**
 * Says what an error is, for the log (F50, design part 3 §17).
 *
 * @param error - what was thrown.
 * @returns its name and the place in our code it came from, and never its text, which can hold a secret.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) {
    return typeof error;
  }
  const place = findPlace(error);
  return place === null ? error.name : `${error.name} at ${place}`;
}

/**
 * Says why something failed, for the log, the team and the admin (F50, design part 3 §17).
 *
 * @param error - what was thrown.
 * @returns the message of a failure that stainlex raised on purpose, which is written for people; of any other error only
 *   what {@link describeError} says.
 */
export function describeFailure(error: unknown): string {
  return error instanceof DomainException
    ? error.message
    : `An internal fault: ${describeError(error)}.`;
}
