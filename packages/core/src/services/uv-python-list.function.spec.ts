import { describe, expect, it } from 'vitest';

import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import { parseUvPythonList } from './uv-python-list.function.js';

describe('parseUvPythonList (M18 task 1355, fix round 2)', () => {
  it('reads the interpreters uv lists, installed or downloadable', () => {
    const entries = [
      { implementation: 'cpython', version: '3.14.3', path: null, variant: 'default' },
      { implementation: 'cpython', version: '3.14.0rc1', path: '/uv/python', variant: 'default' },
    ];

    expect(parseUvPythonList(JSON.stringify(entries))).toEqual(entries);
  });

  it.each([
    ['output that is not JSON', 'error: no such command'],
    ['a JSON object, not a list', '{"version":"3.14.3"}'],
    [
      'an entry without a version',
      '[{"implementation":"cpython","path":null,"variant":"default"}]',
    ],
    [
      'an entry whose path is a number',
      '[{"implementation":"cpython","version":"3.14.3","path":1,"variant":"default"}]',
    ],
    ['a list holding null', '[null]'],
    ['an entry without a variant', '[{"implementation":"cpython","version":"3.14.3","path":null}]'],
  ])('refuses %s with the environment failure, never a raw parse error', (_case, stdout) => {
    expect(() => parseUvPythonList(stdout)).toThrow(CheckEnvironmentUnavailableException);
    expect(() => parseUvPythonList(stdout)).toThrow(
      'uv python list printed no list of interpreters stainlex can read',
    );
  });
});
