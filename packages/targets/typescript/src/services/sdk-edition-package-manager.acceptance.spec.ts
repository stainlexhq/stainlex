import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { buildModel, typeScriptWriter } from '../test-support/sdk-pipeline.spec-support.js';

/** The normalizer fixtures, whose spec and config stand in for a small real SDK. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/sdk-model/normalizer/', import.meta.url),
);

const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-edition-package-manager-'));

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * Writes the normalizer SDK's source and package files under a config whose `edition:` line is
 * replaced and, when given, a `targets.typescript.edition` added.
 *
 * @param edition - the top-level `edition:` date.
 * @param typescriptEdition - the TypeScript target's own edition, or null to leave it unset.
 * @returns every written file.
 */
async function writeSdkAtEdition(
  edition: string,
  typescriptEdition: string | null,
): Promise<readonly IOutputFile[]> {
  const targetLine = 'typescript: { package_name: normalizer }';
  const baseConfig = readFileSync(
    join(fixtureDirectory, 'edition-2026-02-23.stainless.yml'),
    'utf8',
  );
  if (!baseConfig.includes(targetLine)) {
    throw new Error(`the normalizer fixture no longer holds ${targetLine}`);
  }
  const typescriptOptions = typescriptEdition === null ? '' : `, edition: ${typescriptEdition}`;
  const config = baseConfig
    .replace(/^edition: .*$/m, `edition: ${edition}`)
    .replace(targetLine, `typescript: { package_name: normalizer${typescriptOptions} }`);
  const model = await buildModel(
    temporaryDirectory,
    readFileSync(join(fixtureDirectory, 'openapi.yml'), 'utf8'),
    config,
  );
  return typeScriptWriter.write(model, {
    generatorVersion: '0.0.0-test',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
}

/** Finds one written file's contents, failing the test when it is missing. */
function readWritten(files: readonly IOutputFile[], path: string): string {
  const found = files.find((file) => file.path === path);
  if (found === undefined) {
    throw new Error(`nothing was written at ${path}`);
  }
  return found.content;
}

describe('the edition-resolved package manager in written output (F3 acceptance 1, F21)', () => {
  it('f3-acceptance-1-output: edition 2026-01-30 with no typescript edition resolves to typescript.2025-10-08 and writes yarn scripts and no pnpm workspace file', async () => {
    const files = await writeSdkAtEdition('2026-01-30', null);

    expect(readWritten(files, 'scripts/bootstrap')).toContain('yarn install');
    expect(readWritten(files, 'scripts/lint')).not.toContain('pnpm');
    expect(files.some(({ path }) => path === 'pnpm-workspace.yaml')).toBe(false);
  });

  it('typescript.2025-10-08 set explicitly still writes yarn', async () => {
    const files = await writeSdkAtEdition('2026-01-30', 'typescript.2025-10-08');

    expect(readWritten(files, 'scripts/bootstrap')).toContain('yarn install');
    expect(files.some(({ path }) => path === 'pnpm-workspace.yaml')).toBe(false);
  });

  it('targets.typescript.edition typescript.2025-10-10 writes pnpm scripts and a pnpm workspace file (F21)', async () => {
    const files = await writeSdkAtEdition('2026-01-30', 'typescript.2025-10-10');

    expect(readWritten(files, 'scripts/bootstrap')).toContain('pnpm install');
    expect(files.some(({ path }) => path === 'pnpm-workspace.yaml')).toBe(true);
  });
});
