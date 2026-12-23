import { describe, expect, it } from 'vitest';

import { isContainedIn, isSameJson, toComparableJson } from './postman-json-comparison.function.js';

describe('isContainedIn and isSameJson (F49, design 2 §6)', () => {
  it('ignores the fields only the remote holds, and the fields set to undefined', () => {
    expect(
      isContainedIn(
        { id: 'r1', name: 'a', event: undefined },
        { id: 'r1', name: 'a', uid: '1-r1' },
      ),
    ).toBe(true);
    expect(isSameJson({ id: 'r1', event: undefined }, { id: 'r1' })).toBe(true);
  });

  it('tells a value, a list length, a list order and a kind apart', () => {
    expect(isContainedIn({ name: 'a' }, { name: 'b' })).toBe(false);
    expect(isContainedIn(['a'], ['a', 'b'])).toBe(false);
    expect(isContainedIn(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(isContainedIn({ 0: 'a' }, ['a'])).toBe(false);
    expect(isContainedIn(null, {})).toBe(false);
  });

  it('counts a field only the other side holds as a difference in isSameJson', () => {
    expect(isSameJson({ method: 'DELETE' }, { method: 'DELETE', header: [] })).toBe(false);
  });

  it('drops undefined, disabled: false and empty objects and lists in toComparableJson (fix round 1)', () => {
    expect(
      toComparableJson({
        method: 'GET',
        body: {},
        url: { variable: [], query: [{ key: 'a', disabled: false }] },
        description: undefined,
      }),
    ).toEqual({ method: 'GET', url: { query: [{ key: 'a' }] } });
    expect(toComparableJson({ disabled: true })).toEqual({ disabled: true });
    expect(toComparableJson([])).toBeUndefined();
  });

  it("reads Postman's normalised forms as the same (task 1416)", () => {
    const ours = {
      description: { content: 'Pets.', type: 'text/plain' },
      url: {
        variable: [{ key: 'id', type: 'any', description: { content: '', type: 'text/plain' } }],
      },
      auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}' }] },
      body: null,
    };
    const postmans = {
      description: 'Pets.',
      url: { raw: '{{baseUrl}}/pets/:id', variable: [{ key: 'id' }] },
      auth: { type: 'bearer', bearer: [{ key: 'token', value: '{{token}}', type: 'string' }] },
    };

    expect(isSameJson(toComparableJson(ours), toComparableJson(postmans))).toBe(true);
    expect(
      isSameJson(toComparableJson(ours), toComparableJson({ ...postmans, description: 'Dogs.' })),
    ).toBe(false);
    expect(toComparableJson({ auth: { type: 'bearer' } })).toEqual({ auth: { type: 'bearer' } });
    expect(toComparableJson({ body: { mode: 'raw', raw: '{}' } })).toEqual({
      body: { mode: 'raw', raw: '{}' },
    });
  });
});
