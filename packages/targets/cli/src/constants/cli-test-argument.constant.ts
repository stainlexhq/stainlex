import { toGoStringLiteral } from '@stainlex/target-go/naming';
import type { TestValue } from '@stainlex/writer-kit';

import type { ICliInnerFlag } from '../interfaces/i-cli-inner-flag.js';
import { toFlagUses } from './cli-flag-use.constant.js';

/** The Go expression of a file a test sends, which the runtime writes (`internal/mocktest`, task 802). */
const testFileExpression = 'mocktest.File(t)';

/**
 * Writes the arguments that give a flag a value, one line per use of it: one per item for a list flag.
 *
 * @param flag - the flag.
 * @param value - its value.
 * @returns the lines, each Go expressions joined by commas: `"--tags", "a"`.
 */
export const toFlagArguments = (
  flag: Pick<ICliInnerFlag, 'goType' | 'name'>,
  value: TestValue,
): string[] =>
  toFlagUses(flag, value).map((use) => {
    const argument = use.isFile
      ? testFileExpression
      : use.value === null
        ? null
        : toGoStringLiteral(use.value);
    return [toGoStringLiteral(use.flag), ...(argument === null ? [] : [argument])].join(', ');
  });
