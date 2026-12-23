import {
  type IParameterModel,
  ParameterLocation,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import { toParamsFieldTag } from './go-params-struct.constant.js';

/** A plain string. */
const stringType: TypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.string,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/**
 * A required string field at a location.
 *
 * @param wireName - its wire name.
 * @param location - where it travels.
 * @returns the field.
 */
function toField(wireName: string, location: IParameterModel['location']): IGoParamsField {
  return {
    wireName,
    name: 'field',
    type: stringType,
    isRequired: true,
    description: null,
    deprecation: null,
    location,
  };
}

/** Wire names holding each character a raw struct tag or its quoted value cannot hold as-is. */
const hostileWireName = 'a`b"c\\d\ne';

describe('toParamsFieldTag (spec wire names in struct tags)', () => {
  it('writes an ordinary wire name byte for byte as before', () => {
    expect(
      toParamsFieldTag(
        toField('size_gb', ParameterLocation.query),
        'string',
        GoParamsEncoding.json,
        '',
      ),
    ).toBe('`json:"size_gb" api:"required"`');
    expect(
      toParamsFieldTag(
        toField('x-trace', ParameterLocation.header),
        'string',
        GoParamsEncoding.json,
        '',
      ),
    ).toBe('`header:"x-trace,omitzero" json:"-"`');
  });

  it('escapes a backquote, quote, backslash and line break so the tag is valid Go and reads back', () => {
    const quoted = '\\"a`b\\\\\\"c\\\\\\\\d\\\\ne\\"';
    expect(
      toParamsFieldTag(
        toField(hostileWireName, ParameterLocation.query),
        'string',
        GoParamsEncoding.json,
        '',
      ),
    ).toBe(`"json:${quoted} api:\\"required\\""`);
    expect(
      toParamsFieldTag(
        toField(hostileWireName, ParameterLocation.path),
        'string',
        GoParamsEncoding.json,
        '',
      ),
    ).toBe(`"path:${quoted} api:\\"required\\" json:\\"-\\""`);
  });

  it('keeps a raw tag when the escaped wire name holds no backquote', () => {
    expect(
      toParamsFieldTag(
        toField('a"b\\c\nd', ParameterLocation.query),
        'string',
        GoParamsEncoding.query,
        '',
      ),
    ).toBe('`query:"a\\"b\\\\c\\nd" api:"required" json:"-"`');
  });
});
