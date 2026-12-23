import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import type { JsonValue } from '@stainlex/config';
import { describe, expect, it } from 'vitest';

import { requireSeeded, withoutIds } from './postman-converter.spec-support.js';

const childScript = fileURLToPath(
  new URL('../../test/support/convert-in-process.mjs', import.meta.url),
);
const fixturePath = fileURLToPath(
  new URL('../../test/fixtures/cards.openapi.json', import.meta.url),
);

/**
 * Converts the fixture in a fresh Node process, so nothing but the adapter's own seeding can make two runs agree.
 *
 * @param converterDirectory - the seeded converter directory.
 * @returns the collection's text, IDs replaced.
 */
function convertInFreshProcess(converterDirectory: string): string {
  const outcome = spawnSync(process.execPath, [childScript, converterDirectory, fixturePath], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  expect(outcome.stderr).toBe('');
  expect(outcome.status).toBe(0);
  const collection = JSON.parse(outcome.stdout) as JsonValue;
  return withoutIds(collection);
}

describe('OpenApiToPostmanCollectionConverter across processes (F49, task 1403)', () => {
  it('converts the same document to the same bytes apart from IDs in two processes', () => {
    const converterDirectory = requireSeeded();

    expect(convertInFreshProcess(converterDirectory)).toBe(
      convertInFreshProcess(converterDirectory),
    );
  });
});
