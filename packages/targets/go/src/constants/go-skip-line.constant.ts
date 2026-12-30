import { toGoStringLiteral } from './go-string-literal.constant.js';

/** The line breaks of a reason, and the blanks beside them, which are joined onto one line. */
const lineBreakPattern = /\s*[\r\n]+\s*/g;

/**
 * The line that skips a test with a reason, in K's form (K:audience_test.go:17@4b86a0d), which the CLI's tests
 * have too.
 *
 * @param reason - why; empty for a `skip_test_reason` that gives none, which skips the test all the same, as in
 *   TypeScript and Python.
 * @returns the line.
 */
export const renderGoSkipLine = (reason: string): string => {
  const text = reason.trim().replaceAll(lineBreakPattern, ' ');
  return `\tt.Skip(${toGoStringLiteral(text === '' ? 'skipped' : `skipped: ${text}`)})`;
};
