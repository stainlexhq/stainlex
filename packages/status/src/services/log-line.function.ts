import { toSafeText } from './safe-text.function.js';

/** Marks a {@link LogLine}. It exists for the compiler only. */
declare const logLineMark: unique symbol;

/**
 * One line that may be logged. Only {@link logLine} makes one, so a plain text, which an address is, does not compile as
 * an argument of a log call.
 */
export type LogLine = string & { readonly [logLineMark]: true };

/**
 * The one way to make a line for the log (F50, design part 3 §17): a tagged template that takes every address out of
 * the values put into it.
 *
 * @param literals - the parts of the line written in the code.
 * @param values - the values between them, such as a subscriber's id or an error's code.
 * @returns the line.
 * @remarks
 * Name a person by their id, never by their address: ESLint refuses a value whose name says that it is one. What gets
 * past that is replaced by `[address]` here, and never throws, because a log line is written when something else is
 * already wrong.
 */
export function logLine(
  literals: TemplateStringsArray,
  ...values: ReadonlyArray<string | number>
): LogLine {
  const line = literals
    .map((literal, index) => {
      const value = values[index];
      return value === undefined ? literal : `${literal}${toSafeText(String(value))}`;
    })
    .join('');
  return line as LogLine;
}
