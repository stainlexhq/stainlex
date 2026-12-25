import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { loadAcmeFixture } from './acme-fixture.spec-support.js';
import { StatsFileService } from './stats-file.service.js';

/**
 * Hashes a fixture file the way D24 says `.stats.yml` does: MD5 of the raw bytes.
 *
 * @param directory - the fixture directory.
 * @param fileName - the file to hash.
 */
function md5OfFixtureFile(directory: string, fileName: string): string {
  return createHash('md5')
    .update(readFileSync(join(directory, fileName)))
    .digest('hex');
}

const acmeFixture = await loadAcmeFixture();

describe('StatsFileService', () => {
  const { directory, model } = acmeFixture;

  it('.stats.yml is exactly "configured_endpoints: 2\\nopenapi_spec_hash: <md5 of fixture openapi.yml>\\nconfig_hash: <md5 of fixture stainlex.yml>\\n"', () => {
    const file = new StatsFileService().build(model);

    expect(file.path).toBe('.stats.yml');
    expect(file.content).toBe(
      `configured_endpoints: 2\nopenapi_spec_hash: ${md5OfFixtureFile(directory, 'openapi.yml')}\nconfig_hash: ${md5OfFixtureFile(directory, 'stainlex.yml')}\n`,
    );
  });

  it('writes no openapi_spec_url for a local spec', () => {
    expect(new StatsFileService().build(model).content).not.toContain('openapi_spec_url');
  });
});
