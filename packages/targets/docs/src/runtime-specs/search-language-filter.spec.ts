import { afterEach, describe, expect, it, vi } from 'vitest';

import { preselectSearchLanguage } from '../../runtime/lib/search-language-filter.js';

/** The selector of the language filter's checkboxes, as Pagefind draws them: any other finds nothing here. */
const languageCheckboxSelector = 'input[name="language"]';

/** One filter checkbox, as Pagefind draws it. */
interface IFilterOption {
  readonly value: string;
  checked: boolean;
  click: () => void;
}

/** Builds an option that toggles when clicked. */
function buildOption(value: string): IFilterOption {
  const option: IFilterOption = {
    value,
    checked: false,
    click: () => {
      option.checked = !option.checked;
    },
  };
  return option;
}

/**
 * Stands in for the browser: Starlight's search element and the observer of its content.
 *
 * @param hasSearch - whether the page has Starlight's search.
 * @returns the options it holds, empty until the test draws them, and what tells the observer they changed.
 */
function stubBrowser(hasSearch: boolean): { options: IFilterOption[]; draw: () => void } {
  const options: IFilterOption[] = [];
  let observe: (() => void) | undefined;
  const search = {
    querySelectorAll: (selector: string): IFilterOption[] =>
      selector === languageCheckboxSelector ? options : [],
  };
  vi.stubGlobal('document', {
    querySelector: (selector: string): typeof search | null =>
      hasSearch && selector === '#starlight__search' ? search : null,
  });
  vi.stubGlobal(
    'MutationObserver',
    class {
      constructor(private readonly callback: () => void) {}
      observe(): void {
        observe = this.callback;
      }
      disconnect(): void {
        observe = undefined;
      }
    },
  );
  const draw = (): void => {
    observe?.();
  };
  return { options, draw };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('preselectSearchLanguage (M20 task 1551)', () => {
  it('pre-filters search to the current language', () => {
    const { options, draw } = stubBrowser(true);
    preselectSearchLanguage('python');
    draw();
    options.push(buildOption('go'), buildOption('python'));
    draw();
    expect(options.map(({ checked }) => checked)).toEqual([false, true]);
  });

  it('leaves the filter alone after that, so the reader can turn it off', () => {
    const { options, draw } = stubBrowser(true);
    preselectSearchLanguage('python');
    options.push(buildOption('python'));
    draw();
    options[0]?.click();
    draw();
    expect(options[0]?.checked).toBe(false);
  });

  it('does nothing on a site without Starlight’s search', () => {
    const { draw } = stubBrowser(false);
    expect(() => {
      preselectSearchLanguage('python');
      draw();
    }).not.toThrow();
  });
});
