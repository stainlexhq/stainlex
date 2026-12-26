import type { IMethodModel } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { toRawResponseResult } from './go-raw-content.constant.js';

describe('toRawResponseResult (R-K)', () => {
  it.each([
    ['image/png', 'image/png'],
    ['application/octet-stream', 'application/octet-stream'],
    ['text/csv', 'text/csv'],
    ['*/*', '*/*'],
    ['string', '*/*'],
  ])('asks for a %s response with Accept %s', (responseMediaType, accept) => {
    const { preludeLines } = toRawResponseResult({ responseMediaType } as IMethodModel);

    expect(preludeLines).toEqual([
      `\topts = append([]option.RequestOption{option.WithHeader("Accept", "${accept}")}, opts...)`,
    ]);
  });
});
