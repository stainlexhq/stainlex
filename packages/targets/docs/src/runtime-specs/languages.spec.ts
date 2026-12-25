import { describe, expect, it } from 'vitest';

import { resolveLanguageLabel } from '../../runtime/lib/languages.js';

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
