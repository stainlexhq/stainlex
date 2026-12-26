import { describe, expect, it } from 'vitest';

import { RequestEncoding } from '../enums/request-encoding.enum.js';
import { ResponseKind } from '../enums/response-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import {
  resolveNamedJsonAccept,
  resolveNamedJsonMediaType,
  toAcceptMediaType,
  toRequestEncoding,
  toResponseKind,
} from './media-type-encoding.constant.js';

describe('resolveNamedJsonMediaType (R-F)', () => {
  it.each([
    ['application/vnd.api+json', 'application/vnd.api+json'],
    ['application/merge-patch+json; charset=utf-8', 'application/merge-patch+json; charset=utf-8'],
    ['application/*+json', null],
    ['application/json', null],
    ['Application/JSON; charset=utf-8', null],
    ['multipart/form-data', null],
    ['application/octet-stream', null],
    [null, null],
  ])('reads %s as %s', (requestMediaType, expected) => {
    const method = {
      requestMediaType,
      requestEncoding: toRequestEncoding(requestMediaType),
    } as IMethodModel;

    expect(resolveNamedJsonMediaType(method)).toBe(expected);
  });
});

describe('resolveNamedJsonAccept', () => {
  it.each([
    ['application/scim+json', 'application/scim+json'],
    ['application/x-ndjson', 'application/x-ndjson'],
    ['application/json; charset=utf-8', null],
    ['image/png', null],
    [null, null],
  ])('reads %s as %s', (responseMediaType, expected) => {
    const responseKind = toResponseKind(responseMediaType, false);

    expect(resolveNamedJsonAccept({ responseMediaType, responseKind } as IMethodModel)).toBe(
      expected,
    );
  });
});

describe('toAcceptMediaType (R-K)', () => {
  it.each([
    ['image/png', 'image/png'],
    ['Application/PDF; version=1', 'Application/PDF; version=1'],
    ['application/*', 'application/*'],
    ['*/*', '*/*'],
    ['string', '*/*'],
    ['application/vnd.api+json; charset=utf-8', 'application/vnd.api+json'],
    ['application/vnd.api+json;Charset="utf-8" ; ext=bulk', 'application/vnd.api+json; ext=bulk'],
    ['text/csv; charset=utf-8', 'text/csv; charset=utf-8'],
  ])('asks for %s with %s', (mediaType, accept) => {
    expect(toAcceptMediaType(mediaType)).toBe(accept);
  });
});

describe('toRequestEncoding and toResponseKind (F15)', () => {
  it.each([
    ['application/json; charset=utf-8', RequestEncoding.json],
    ['Application/JSON', RequestEncoding.json],
    ['application/vnd.api+json', RequestEncoding.json],
    ['Multipart/Form-Data; boundary=x', RequestEncoding.multipart],
    ['application/x-www-form-urlencoded; charset=utf-8', RequestEncoding.formUrlEncoded],
    ['Application/X-NDJSON; charset=utf-8', RequestEncoding.ndjson],
    ['application/jsonl', RequestEncoding.jsonl],
    ['application/x-jsonl', RequestEncoding.jsonl],
    ['TEXT/CSV', RequestEncoding.text],
    ['image/png', RequestEncoding.binary],
    ['*/*', RequestEncoding.binary],
  ])('a %s request body is %s', (mediaType, encoding) => {
    expect(toRequestEncoding(mediaType)).toBe(encoding);
  });

  it.each([
    ['application/problem+json', false, ResponseKind.json],
    ['Text/Event-Stream; charset=utf-8', true, ResponseKind.sse],
    ['text/event-stream', false, ResponseKind.binary],
    ['application/x-ndjson', false, ResponseKind.jsonl],
    ['text/html; charset=utf-8', false, ResponseKind.text],
    ['application/*', false, ResponseKind.binary],
  ])('a %s response (streaming block: %s) is %s', (mediaType, hasStreamingBlock, kind) => {
    expect(toResponseKind(mediaType, hasStreamingBlock)).toBe(kind);
  });

  it('no body is no encoding and no response kind', () => {
    expect(toRequestEncoding(null)).toBeNull();
    expect(toResponseKind(null, true)).toBe(ResponseKind.none);
  });
});
