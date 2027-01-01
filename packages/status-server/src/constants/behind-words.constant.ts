/** Said on every screen while the database is an old copy (F50, design part 3 §16.2). */
export const behindWords = {
  title: 'What you save now is not published.',
  text: 'The public page holds changes that are not here. If an old copy of the database was put in place, run "stainlex status restore" on the server. If not, somebody else may have the key of the public store: make a new key, then put an earlier publish.json back. Readers keep the page as it is until then.',
} as const;
