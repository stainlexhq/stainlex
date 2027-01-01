import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { replaceOnce } from '../../../../test/support/replace-once.mjs';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/acme/m0/', import.meta.url),
);

/**
 * The npm publisher through the real composition root (F39, M6 task 579): `publish.npm` reaches the
 * TypeScript output as `publish-npm.yml` and `bin/publish-npm`, and the key is honoured. The checks
 * are faked, so no toolchain runs.
 */
describe('TargetBuildService writes the registry publishers’ files (F39, task 579)', () => {
  const core = createStainlexCore({
    clock: { now: () => new Date(0) },
    random: { nextFloat: () => 0.5 },
  });
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-target-publishing-'));

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * Builds the acme fixture with the given TypeScript publish and codeflow lines.
   *
   * @param publishSetting - the value of `targets.typescript.publish`, or `null` for none.
   * @param codeflowLine - a line to add as the whole `codeflow` flow mapping, or `null`.
   * @returns the build outcome and a reader of the TypeScript output's files.
   */
  async function buildAcme(
    publishSetting: string | null,
    codeflowLine: string | null,
  ): Promise<{
    outcome: Awaited<ReturnType<typeof core.build>>;
    exists: (path: string) => boolean;
    read: (path: string) => string;
  }> {
    const directory = mkdtempSync(join(temporaryRoot, 'run-'));
    cpSync(fixtureDirectory, directory, { recursive: true });
    const configPath = join(directory, 'stainlex.yml');
    const withPublish = replaceOnce(
      readFileSync(configPath, 'utf8'),
      'typescript: { package_name: acme }',
      publishSetting === null
        ? 'typescript: { package_name: acme }'
        : `typescript: { package_name: acme, publish: ${publishSetting} }`,
    );
    writeFileSync(
      configPath,
      codeflowLine === null
        ? withPublish
        : `${withPublish}
codeflow: ${codeflowLine}
`,
    );
    vi.spyOn(CheckCommandRunnerService.prototype, 'run').mockResolvedValue(true);
    vi.spyOn(ReadmeBlockCheckService.prototype, 'check').mockResolvedValue();
    const outcome = await core.build(createAcmeBuildRequest(directory));
    return {
      outcome,
      exists: (path) => existsSync(join(directory, 'out/typescript', path)),
      read: (path) => readFileSync(join(directory, 'out/typescript', path), 'utf8'),
    };
  }

  it.each([
    ['{ auth_method: oidc }', 'id-token: write', []],
    ['true', 'NPM_TOKEN: ', ['TypeScript/PublishingWithoutOIDC']],
  ])(
    'publish.npm: %s writes publish-npm.yml and bin/publish-npm beside the SDK',
    async (npmSetting, workflowLine, publishingCodes) => {
      const { outcome, read } = await buildAcme(`{ npm: ${npmSetting} }`, null);

      const codes = outcome.diagnostics.map(({ code }) => code);
      expect(codes).not.toContain('Config/NotYetHonoured');
      expect(codes.filter((code) => code.startsWith('TypeScript/Publishing'))).toEqual(
        publishingCodes,
      );
      expect(read('.github/workflows/publish-npm.yml')).toContain(workflowLine);
      expect(read('bin/publish-npm')).toContain('npm view "$PACKAGE_NAME@$VERSION" version');
    },
  );

  it('writes the release doctor beside the publish workflow, checking NPM_TOKEN under a token (F39, task 582)', async () => {
    const { outcome, read } = await buildAcme('{ npm: true }', null);

    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Config/NotYetHonoured');
    expect(read('.github/workflows/release-doctor.yml')).toContain(
      `NPM_TOKEN: \${{ secrets.NPM_TOKEN }}`,
    );
    expect(read('bin/check-release-environment')).toContain('NPM_TOKEN');
  });

  it('writes a release doctor with no check under npm OIDC (F39 acceptance 1)', async () => {
    const { read } = await buildAcme('{ npm: { auth_method: oidc } }', null);

    expect(read('.github/workflows/release-doctor.yml')).not.toContain('NPM_TOKEN');
    expect(read('bin/check-release-environment')).not.toContain('NPM_TOKEN');
  });

  it('codeflow.publish_packages: false writes no publish job and no doctor, and raises no NotYetHonoured', async () => {
    const { outcome, exists } = await buildAcme('{ npm: true }', '{ publish_packages: false }');

    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Config/NotYetHonoured');
    expect(exists('.github/workflows/publish-npm.yml')).toBe(false);
    expect(exists('bin/publish-npm')).toBe(false);
    expect(exists('.github/workflows/release-doctor.yml')).toBe(false);
    expect(exists('bin/check-release-environment')).toBe(false);
  });

  it('codeflow.release_environment is the environment of the publish job', async () => {
    const { outcome, read } = await buildAcme(
      '{ npm: true }',
      '{ release_environment: production-release }',
    );

    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Config/NotYetHonoured');
    expect(read('.github/workflows/publish-npm.yml')).toContain(
      'environment: "production-release"',
    );
  });

  it('runs the release doctor in the publish job environment: the registry own, else codeflow (F39, task 582)', async () => {
    const inherited = await buildAcme(
      '{ npm: true }',
      '{ release_environment: production-release }',
    );
    const own = await buildAcme(
      '{ npm: { release_environment: npm-release } }',
      '{ release_environment: production-release }',
    );

    expect(inherited.read('.github/workflows/release-doctor.yml')).toContain(
      'environment: "production-release"',
    );
    expect(own.read('.github/workflows/release-doctor.yml')).toContain(
      'environment: "npm-release"',
    );
  });

  it('publish.jsr writes publish-jsr.yml, bin/publish-jsr and jsr.json, and no check for the doctor under OIDC', async () => {
    const { outcome, read } = await buildAcme("{ jsr: { package_name: '@acme/sdk' } }", null);

    expect(outcome.diagnostics.map(({ code }) => code)).not.toContain('Config/NotYetHonoured');
    expect(read('.github/workflows/publish-jsr.yml')).toContain('id-token: write');
    expect(read('bin/publish-jsr')).toContain('deno@');
    expect(read('jsr.json')).toContain('"name": "@acme/sdk"');
    expect(read('bin/check-release-environment')).not.toContain('JSR_TOKEN');
  });
});
