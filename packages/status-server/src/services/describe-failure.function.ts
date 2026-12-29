import { DomainException } from '@stainlex/diagnostics';

/** A line of a stack: the function, when it has a name, and the file with its line. */
const framePattern = /^\s+at (?:(?:async |new )*([\w$.<>#]+) .*\()?.*?([\w.-]+:\d+):\d+\)?$/u;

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
  const own = lines.map((line) => framePattern.exec(line)).find((frame) => isOwnFrame(frame));
  const [, functionName, file = ''] = own ?? [];
  if (file === '') {
    return null;
  }
  return functionName === undefined ? file : `${functionName} (${file})`;
}

/** @returns whether a line is in stainlex, which npm itself installs into a folder `node_modules`. */
function isOwnFrame(frame: RegExpExecArray | null): boolean {
  if (frame === null || frame[0].includes('node:')) {
    return false;
  }
  const packages = frame[0].split(/node_modules[\\/]/u).slice(1);
  return packages.at(-1)?.startsWith('@stainlex') ?? true;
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
