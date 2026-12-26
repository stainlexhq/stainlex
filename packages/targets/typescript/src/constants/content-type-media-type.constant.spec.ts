import { type IMethodModel, RequestEncoding } from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { resolveContentTypeMediaType } from './content-type-media-type.constant.js';

describe('resolveContentTypeMediaType', () => {
  it.each([
    ['application/merge-patch+json', RequestEncoding.json, 'application/merge-patch+json'],
    ['application/*+json', RequestEncoding.json, null],
    ['application/json; charset=utf-8', RequestEncoding.json, null],
    ['text/plain', RequestEncoding.text, 'text/plain'],
    ['application/octet-stream', RequestEncoding.binary, 'application/octet-stream'],
    ['multipart/form-data', RequestEncoding.multipart, null],
    [null, null, null],
  ])('reads %s, sent as %s, as %s', (requestMediaType, requestEncoding, expected) => {
    const method = { requestMediaType, requestEncoding } as IMethodModel;

    expect(resolveContentTypeMediaType(method)).toBe(expected);
  });
});
