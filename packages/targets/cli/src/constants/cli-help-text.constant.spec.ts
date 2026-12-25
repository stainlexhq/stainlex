import { describe, expect, it } from 'vitest';

import { toHelpText } from './cli-help-text.constant.js';

describe('toHelpText (M10 task 806)', () => {
  it('takes out what a terminal acts on, and keeps tabs and line breaks', () => {
    expect(toHelpText('a\u001b[31mb\u0007\u009bc\u007f\u202ed\r\ne\tf\rg\u0000')).toBe(
      'a[31mbcd\ne\tfg',
    );
    expect(toHelpText('Größe — 100 % ✓')).toBe('Größe — 100 % ✓');
  });
});
