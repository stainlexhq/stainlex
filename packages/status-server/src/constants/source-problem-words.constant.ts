import { SourceProblem } from '../enums/source-problem.enum.js';

const goesOn =
  'Start the import again, and it goes on from there. What is older than an hour is read again.';

/** What went wrong with reading Statuspage, and what to do next. */
export const sourceProblemWords: Readonly<Record<SourceProblem, string>> = {
  [SourceProblem.keyRefused]: `Statuspage refused the API key. It may be mistyped, or have ended. Make a new one. ${goesOn}`,
  [SourceProblem.pageMissing]:
    'The account of this API key has no page with this id. Look at the id in the address of the page in Statuspage.',
  [SourceProblem.accountEmpty]:
    'The account of this API key has no status page. Make the key in the account that has yours.',
  [SourceProblem.tooBusy]: `Statuspage keeps saying that there are too many requests. Something else may be using a key of this account. ${goesOn}`,
  [SourceProblem.noAnswer]: `Statuspage does not answer. ${goesOn}`,
  [SourceProblem.answerUnknown]: `Statuspage gave an answer that this release cannot read. ${goesOn}`,
};
