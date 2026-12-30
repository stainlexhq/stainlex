import { describe, expect, it } from 'vitest';

import { createGoodDayModel } from '../test-support/front-page-models.spec-support.js';
import { createLinkedPage } from '../test-support/site-model-parts.spec-support.js';
import { listImageKeys } from './list-image-keys.function.js';

describe('listImageKeys (F50, task 1736)', () => {
  it('lists every image a page can name, or a pass would delete the one it does not know', () => {
    const model = createGoodDayModel();
    const { page } = model;
    const names = Object.keys(page).filter((name) => name.endsWith('Key'));
    expect(names).toContain('logoKey');
    for (const name of names) {
      const key = `assets/${name}.png`;
      expect(listImageKeys({ ...model, page: { ...page, [name]: key } })).toContain(key);
    }
    const linkedPages = [
      createLinkedPage('one', { logoKey: 'assets/one.png' }),
      createLinkedPage('two'),
    ];
    expect(listImageKeys({ ...model, linkedPages })).toEqual(['assets/one.png']);
  });
});
