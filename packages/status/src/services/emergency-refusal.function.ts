import { ChangeIdReusedException } from '../exceptions/change-id-reused.exception.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { DatabaseUnusableException } from '../exceptions/database-unusable.exception.js';
import { EditedMeanwhileException } from '../exceptions/edited-meanwhile.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';

/**
 * Tells whether a file could not be tried now, and is as good as before: then the next pass tries again.
 *
 * @param error - why taking it in failed.
 * @returns whether it was the database, or somebody who kept changing the page.
 */
export function isPassingFault(error: unknown): boolean {
  return error instanceof DatabaseUnusableException || error instanceof EditedMeanwhileException;
}

/**
 * Says why a file did not fit.
 *
 * @param error - why taking it in failed.
 * @returns the reason, as the end of a sentence. A fault of stainlex itself is one too: no file may stop those after it.
 */
export function describeMisfit(error: unknown): string {
  if (error instanceof ChangeRefusedException || error instanceof TargetMissingException) {
    return error.reasonText;
  }
  return error instanceof ChangeIdReusedException
    ? 'its id belongs to another change.'
    : 'the database refused it.';
}
