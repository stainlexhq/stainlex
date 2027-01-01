import { SourceProblem } from '../enums/source-problem.enum.js';

const goesOn =
  'Start the import again, and it goes on from there. What is older than an hour is read again.';

/** What went wrong with reading a service, by its name, and what to do next. */
export const sourceProblemWords: Readonly<Record<SourceProblem, (name: string) => string>> = {
  [SourceProblem.keyRefused]: (name) =>
    `${name} refused the API key. It may be mistyped, or have ended. Make a new one. ${goesOn}`,
  [SourceProblem.pageMissing]: (name) =>
    `The account of this API key has no page with this id. Look at the id in the address of the page in ${name}.`,
  [SourceProblem.accountEmpty]: () =>
    'The account of this API key has no status page. Make the key in the account that has yours.',
  [SourceProblem.tooBusy]: (name) =>
    `${name} keeps saying that there are too many requests. Something else may be using a key of this account. ${goesOn}`,
  [SourceProblem.noAnswer]: (name) => `${name} does not answer. ${goesOn}`,
  [SourceProblem.roleRefused]: (name) =>
    `The role of this API key may not read what the page needs. Make a key in ${name} whose role may read everything of the page. ${goesOn}`,
  [SourceProblem.publicPageUnread]: (name) =>
    `Your public page at ${name} did not say which components it shows. Without that, one that is hidden there could become public here. Open the page in a private window: everybody must be able to read it. ${goesOn}`,
  [SourceProblem.formUnknown]: (name) =>
    `${name} gave something in a form that this release does not know, and none of that came over. Update stainlex, and start the import again.`,
  [SourceProblem.answerUnknown]: (name) =>
    `${name} gave an answer that this release cannot read. ${goesOn}`,
  [SourceProblem.listEndless]: (name) =>
    `${name} gives one of its lists without an end. What was read is kept. Start the import again in an hour: then the list is read from its beginning. If it stops here again, ask the support of ${name}.`,
};
