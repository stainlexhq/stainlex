// Unit tests of `stringifyQuery`, the encoder of every request's query string, in an SDK whose query
// parameters are all strings, numbers and booleans. This template ships as
// `tests/stringifyQuery.test.ts` in place of the runtime encoder's, where `internal/utils/query.ts` is
// the scalar encoder (`runtime/src/internal/utils/query-scalar.ts`, shipped at that path).

import { stringifyQuery } from '../src/internal/utils/query';

describe('stringifyQuery', () => {
  const encodingCases: ReadonlyArray<readonly [object, string]> = [
    [{ a: '1', b: 2, c: true }, 'a=1&b=2&c=true'],
    [{ a: null, b: false, c: undefined }, 'a=&b=false'],
    [{ q: 'x y' }, 'q=x%20y'],
    [
      { 'a/b': 'c/d', 'e=f': 'g&h' },
      `${encodeURIComponent('a/b')}=${encodeURIComponent('c/d')}&${encodeURIComponent('e=f')}=${encodeURIComponent('g&h')}`,
    ],
  ];

  for (const [input, expected] of encodingCases) {
    it(`${JSON.stringify(input)} -> ${expected}`, () => {
      expect(stringifyQuery(input)).toEqual(expected);
    });
  }

  for (const value of [[], ['a', 'b'], {}, { a: 1 }, new Date(0)]) {
    it(`refuses ${JSON.stringify(value)}`, () => {
      expect(() => stringifyQuery({ value })).toThrow(
        `Cannot stringify type ${typeof value}: the query parameter value takes`,
      );
    });
  }
});
