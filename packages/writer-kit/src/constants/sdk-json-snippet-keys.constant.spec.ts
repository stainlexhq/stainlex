import type { IMethodExampleModel } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { listSdkJsonExampleNames } from './sdk-json-snippet-keys.constant.js';

/** An example with only a title, as the names read nothing else. */
function toExample(title: string | null): IMethodExampleModel {
  return { title, requests: [], response: null };
}

describe('listSdkJsonExampleNames (M8 task 721, review M-2)', () => {
  it('names each example by its title, else Example <n>, a repeat made unique in spec order', () => {
    expect(listSdkJsonExampleNames(['Fetch', null, 'Fetch', 'Example 2'].map(toExample))).toEqual([
      'Fetch',
      'Example 2',
      'Fetch 2',
      'Example 2 2',
    ]);
  });
});
