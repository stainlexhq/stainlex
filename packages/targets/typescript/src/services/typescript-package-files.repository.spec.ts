import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PackageManager } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { FileHeaderService } from './file-header.service.js';
import { TypeScriptExportsMapService } from './typescript-exports-map.service.js';
import { TypeScriptPackageFilesService } from './typescript-package-files.service.js';

/** The `scripts` of a written `package.json`. */
interface IParsedScripts {
  scripts: Record<string, string>;
}

const model = await buildAcmeFixtureModel();

const packageFilesService = new TypeScriptPackageFilesService(
  new FileHeaderService(),
  new TypeScriptExportsMapService(),
);

const hostedStainlessChecker = fileURLToPath(
  new URL('../../../../../tools/check-no-hosted-stainless.mjs', import.meta.url),
);

/**
 * Builds the package files of the acme model with a package manager and file header.
 *
 * @param packageManager - the package manager the client model names.
 * @param fileHeader - `settings.file_header`, or `null`.
 */
function buildWith(
  packageManager: PackageManager,
  fileHeader: string | null = null,
): readonly IOutputFile[] {
  return packageFilesService.build(
    { ...model, client: { ...model.client, packageManager, fileHeader } },
    ['src/index.ts'],
  );
}

/**
 * Finds one file's content by path.
 *
 * @param files - the files written.
 * @param path - the POSIX path to find.
 */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

describe('TypeScriptPackageFilesService repository scripts and CI workflow (F34, M2c task 107)', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-repository-'));

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it.each([
    [PackageManager.pnpm, 'pnpm install'],
    [PackageManager.yarn, 'yarn install'],
    [PackageManager.npm, 'npm install'],
  ])('scripts/bootstrap runs the install of package_manager %s', (packageManager, install) => {
    const bootstrap = contentOf(buildWith(packageManager), 'scripts/bootstrap');

    expect(bootstrap.split('\n')[0]).toBe('#!/usr/bin/env bash');
    expect(bootstrap.split('\n')).toContain(install);
    for (const other of ['pnpm', 'yarn', 'npm'].filter((name) => name !== String(packageManager))) {
      expect(bootstrap).not.toMatch(new RegExp(`\\b${other} `));
    }
  });

  it('scripts/format runs prettier and scripts/lint type-checks, each through the package manager', () => {
    const files = buildWith(PackageManager.pnpm);

    expect(contentOf(files, 'scripts/format')).toContain('pnpm exec prettier --write');
    expect(contentOf(files, 'scripts/lint')).toContain('pnpm exec tsc --noEmit -p tsconfig.json');
    expect(contentOf(buildWith(PackageManager.yarn), 'scripts/lint')).toContain(
      'yarn tsc --noEmit -p tsconfig.json',
    );
    expect(contentOf(buildWith(PackageManager.npm), 'scripts/lint')).toContain(
      'npm exec -- tsc --noEmit -p tsconfig.json',
    );
  });

  it('package.json scripts run lint, format and fix through bash like the test scripts', () => {
    const { scripts } = JSON.parse(
      contentOf(buildWith(PackageManager.pnpm), 'package.json'),
    ) as IParsedScripts;

    expect(scripts.lint).toBe('bash ./scripts/lint');
    expect(scripts.format).toBe('bash ./scripts/format');
    expect(scripts.fix).toBe('bash ./scripts/format');
  });

  it('ci.yml has lint, build and test jobs on ubuntu-latest with setup-node, each bootstrapping first', () => {
    const workflow = contentOf(buildWith(PackageManager.pnpm), '.github/workflows/ci.yml');

    for (const job of ['lint', 'build', 'test']) {
      expect(workflow).toMatch(new RegExp(`^  ${job}:\n    name: ${job}\n`, 'm'));
    }
    expect(workflow.match(/runs-on: ubuntu-latest/g)).toHaveLength(3);
    expect(workflow.match(/uses: actions\/setup-node@/g)).toHaveLength(3);
    expect(workflow.match(/node-version: '24'/g)).toHaveLength(3);
    expect(workflow.match(/run: bash \.\/scripts\/bootstrap/g)).toHaveLength(3);
    expect(workflow).toContain('run: bash ./scripts/lint');
    expect(workflow).toContain('run: bash ./scripts/build-all');
    expect(workflow).toContain('run: bash ./scripts/test');
  });

  it('ci.yml installs only the package manager the runner lacks', () => {
    expect(contentOf(buildWith(PackageManager.pnpm), '.github/workflows/ci.yml')).toContain(
      'npm install --global pnpm',
    );
    for (const packageManager of [PackageManager.yarn, PackageManager.npm]) {
      expect(contentOf(buildWith(packageManager), '.github/workflows/ci.yml')).not.toContain(
        'npm install --global',
      );
    }
  });

  it('the new scripts keep their shebang first under a file header', () => {
    const files = buildWith(PackageManager.pnpm, 'Copyright Acme.');

    for (const path of ['scripts/bootstrap', 'scripts/format', 'scripts/lint']) {
      expect(contentOf(files, path).split('\n').slice(0, 3)).toEqual([
        '#!/usr/bin/env bash',
        '',
        '# Copyright Acme.',
      ]);
    }
  });

  it('check-no-hosted-stainless passes on the written files', () => {
    for (const packageManager of Object.values(PackageManager)) {
      for (const file of buildWith(packageManager)) {
        const path = join(temporaryRoot, packageManager, file.path);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, file.content);
      }
    }

    const checkerOutput = execFileSync(
      process.execPath,
      [hostedStainlessChecker, '--root', temporaryRoot, '--sdk-output'],
      { encoding: 'utf8' },
    );

    expect(checkerOutput).toContain('No hosted-Stainless identifiers');
  });
});
