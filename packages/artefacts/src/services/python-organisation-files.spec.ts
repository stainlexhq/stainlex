import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { IStainlessConfig } from '@stainlex/config';
import { describe, expect, it } from 'vitest';

import { createTestPythonModule } from '../../../targets/python/src/test-support/readme-pipeline.spec-support.js';
import { loadAcmeFixture } from './acme-fixture.spec-support.js';
import { OrganisationFilesService } from './organisation-files.service.js';

const acmeFixture = await loadAcmeFixture();

/** Where the reference cache keeps the pinned CONTRIBUTING.md of A and GP, when it is seeded. */
const pinnedGuides = [
  ['A', 'anthropic-sdk-python-0.90.0-source'],
  ['GP', 'gcore-python-a64efa11-source'],
].map(([name, directory]) => ({
  name,
  path: fileURLToPath(
    new URL(`../../../../test/reference/.cache/${directory}/CONTRIBUTING.md`, import.meta.url),
  ),
}));

/** The headings the Python guide shares with both pinned guides (A and GP agree on all of them). */
const sharedHeadings = [
  '## Setting up the environment',
  '## Modifying/Adding code',
  '## Using the repository from source',
  '## Running tests',
  '## Linting and formatting',
];

describe('the Python organisation files', () => {
  const { pythonWriter } = createTestPythonModule();
  const service = new OrganisationFilesService(pythonWriter.languageProfile);
  const config: IStainlessConfig = {
    ...acmeFixture.config,
    organization: { name: 'acme', security_contact: 'security@acme.example' },
    codeflow: { code_owners: { '/src/acme/lib': ['@acme/sdk'] } },
  };
  const model = {
    ...acmeFixture.model,
    pythonTarget: { target: 'python' as const, packageName: 'acme', useUv: true },
  };

  it('writes CONTRIBUTING.md, SECURITY.md and CODEOWNERS for a Python SDK', () => {
    const files = service.build(model, config);

    expect(files.map((file) => file.path)).toEqual([
      'CONTRIBUTING.md',
      'SECURITY.md',
      'CODEOWNERS',
    ]);
    expect(files[0]?.content).toContain('Python library');
    expect(files[0]?.content).toContain('./scripts/bootstrap');
    expect(files[0]?.content).not.toContain('pnpm');
    expect(files[1]?.content).toContain('security@acme.example');
    expect(files[2]?.content).toBe('/src/acme/lib @acme/sdk\n');
  });

  it.each(pinnedGuides)(
    "keeps the headings and the scripts $name's pinned CONTRIBUTING.md has",
    ({ path }) => {
      if (!existsSync(path)) {
        return;
      }
      const pinned = readFileSync(path, 'utf8');
      const guide = service.build(model, config)[0]?.content ?? '';

      for (const heading of sharedHeadings) {
        expect(`\n${pinned}`).toContain(`\n${heading}\n`);
        expect(guide).toContain(`\n${heading}\n`);
      }
      for (const script of ['bootstrap', 'mock', 'test', 'lint', 'format']) {
        expect(pinned).toContain(`./scripts/${script}`);
        expect(guide).toContain(`./scripts/${script}`);
      }
    },
  );
});
