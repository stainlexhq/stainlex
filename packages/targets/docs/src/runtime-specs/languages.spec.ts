import { describe, expect, it } from 'vitest';

import { listLanguageSearchTags, resolveLanguageLabel } from '../../runtime/lib/languages.js';

describe('resolveLanguageLabel', () => {
  it('names the SDK languages and http', () => {
    expect(['typescript', 'python', 'go', 'http', 'csharp'].map(resolveLanguageLabel)).toEqual([
      'TypeScript',
      'Python',
      'Go',
      'HTTP',
      'C#',
    ]);
  });

  it('capitalises a language it does not know', () => {
    expect(resolveLanguageLabel('swift')).toBe('Swift');
  });
});

describe('listLanguageSearchTags', () => {
  it('puts a page into the search results of every language', () => {
    expect(listLanguageSearchTags(['python', 'http'])).toEqual([
      {
        tag: 'meta',
        attrs: { 'data-pagefind-filter': 'language[content]', content: 'python' },
      },
      {
        tag: 'meta',
        attrs: { 'data-pagefind-filter': 'language[content]', content: 'http' },
      },
    ]);
  });
});
