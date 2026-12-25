/// <reference lib="dom" />
/// <reference lib="dom.iterable" />

/** Where Starlight's search renders Pagefind's form and filters. */
const searchSelector = '#starlight__search';

/**
 * Turns on the search filter of the current page's language, once, when Pagefind has drawn its filters: the reader's
 * first results are then in the language being read. The filter is an ordinary checkbox, so the reader can turn it
 * off again to search the guides and the other languages.
 *
 * @remarks
 * This runs in the browser. Pagefind draws the filters when the search is first used, so there is nothing to do, and
 * nothing is loaded, before that. A site without Starlight's own search has no such element, and is left alone.
 *
 * @param language - the page's language, the value of its `language` filter.
 */
export function preselectSearchLanguage(language: string): void {
  const search = document.querySelector(searchSelector);
  if (search === null) {
    return;
  }
  const observer = new MutationObserver(() => {
    const options = [...search.querySelectorAll<HTMLInputElement>('input[name="language"]')];
    const option = options.find(({ value }) => value === language);
    if (option !== undefined) {
      observer.disconnect();
      if (!option.checked) {
        option.click();
      }
    }
  });
  observer.observe(search, { childList: true, subtree: true });
}
