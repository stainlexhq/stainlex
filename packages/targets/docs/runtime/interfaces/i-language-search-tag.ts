/** The head tag that adds a page to the search filter of one language, as Starlight's `head` takes it. */
export interface ILanguageSearchTag {
  readonly tag: 'meta';
  readonly attrs: Record<string, string>;
}
