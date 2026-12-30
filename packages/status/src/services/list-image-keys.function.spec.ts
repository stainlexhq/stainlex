import { describe, expect, it } from 'vitest';

import { createGoodDayModel } from '../test-support/front-page-models.spec-support.js';
import { listImageKeys } from './list-image-keys.function.js';

describe('listImageKeys (F50, task 1736)', () => {
  it('lists every image a page can name, or a pass would delete the one it does not know', () => {
    const { page } = createGoodDayModel();
    const names = Object.keys(page).filter((name) => name.endsWith('Key'));
    expect(names).toContain('logoKey');
    for (const name of names) {
      const key = `assets/${name}.png`;
      expect(listImageKeys({ ...page, [name]: key })).toContain(key);
    }
  });
});
