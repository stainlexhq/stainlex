import { describe, expect, it } from 'vitest';

import { isMethodAvailable } from '../../runtime/lib/availability.js';
import { buildPetstoreSdkJson } from '../test-support/docs-sdk-json.spec-support.js';

const createPath = '(resource) pets > (method) create';
const petstore = buildPetstoreSdkJson();

describe('isMethodAvailable (M20 task 1551)', () => {
  it('finds a method by its declaration or its snippet, and every method over HTTP', () => {
    const withoutDeclarations = { ...petstore, decls: {} };
    const withoutPython = {
      ...petstore,
      decls: { ...petstore.decls, python: {} },
      snippets: { ...petstore.snippets, 'python.default': {} },
    };
    expect(isMethodAvailable(petstore, 'python', createPath)).toBe(true);
    expect(isMethodAvailable(withoutDeclarations, 'python', createPath)).toBe(true);
    expect(isMethodAvailable(withoutPython, 'python', createPath)).toBe(false);
    expect(isMethodAvailable(withoutPython, 'http', createPath)).toBe(true);
    expect(isMethodAvailable(petstore, 'go', createPath)).toBe(false);
  });
});
