import { StatuspageProblem } from '../enums/statuspage-problem.enum.js';

const goesOn =
  'Start the import again, and it goes on from there. What is older than an hour is read again.';

/** What went wrong with reading Statuspage, and what to do next. */
export const statuspageProblemWords: Readonly<Record<StatuspageProblem, string>> = {
  [StatuspageProblem.keyRefused]: `Statuspage refused the API key. It may be mistyped, or have ended. Make a new one. ${goesOn}`,
  [StatuspageProblem.pageMissing]:
    'The account of this API key has no page with this id. Look at the id in the address of the page in Statuspage.',
  [StatuspageProblem.accountEmpty]:
    'The account of this API key has no status page. Make the key in the account that has yours.',
  [StatuspageProblem.tooBusy]: `Statuspage keeps saying that there are too many requests. Something else may be using a key of this account. ${goesOn}`,
  [StatuspageProblem.noAnswer]: `Statuspage does not answer. ${goesOn}`,
  [StatuspageProblem.answerUnknown]: `Statuspage gave an answer that this release cannot read. ${goesOn}`,
  [StatuspageProblem.listEndless]:
    'Statuspage gives one of its lists without an end. What was read is kept. Start the import again in an hour: then the list is read from its beginning. If it stops here again, ask the support of Statuspage.',
};
