import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { planGoSeed, requireGoModuleCache } from '../../../../tools/seed-go-modules.mjs';
import { createStainlexCore } from '../core.module.js';
import { createAcmeBuildRequest } from './acme-model.spec-support.js';

/** The repository root, where the fixtures and the seeded Go module cache live. */
const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** The Petstore fixture: a Swagger 2 spec converted to OpenAPI 3, and the config that binds its JSON operations. */
const petstoreDirectory = join(repositoryRoot, 'test/fixtures/openapi/petstore-swagger2');

/**
 * The Petstore config's OAuth2 scheme, bound as a client option: Prism enforces it, and without it
 * the Go target is blocked by a client-level shape, which `--skip-unsupported` never skips.
 */
const petstoreOAuthOption =
  '    petstore_auth: { type: string, read_env: PETSTORE_AUTH_TOKEN, auth: { security_scheme: petstore_auth } }\n';

/** The Python and Go targets, in place of the fixture's TypeScript one. */
const petstoreTargets = [
  '  python: { package_name: petstore }',
  '  go: { package_name: petstore, options: { go_module_path_override: example.invalid/petstore } }',
  '',
].join('\n');

/**
 * The Petstore operations left out of the staged config, each for a reason in the spec itself, not
 * in a writer: these declare only error responses (400, 404), so Prism answers every call with the
 * error and the generated test, which expects success, fails; and these declare only a default
 * response (`Response/OnlyDefaultResponse`), an Error of the SDK model. The methods the writers
 * cannot write yet stay, for `--skip-unsupported` to leave out.
 */
const petstoreExcludedMethods: readonly RegExp[] = [
  /^ {6}delete: delete \/pet\/\{petId\}\n/mu,
  /^ {6}delete_order: .*\n/mu,
  /^ {6}update: put \/user\/\{username\}\n/mu,
  /^ {6}delete: delete \/user\/\{username\}\n/mu,
  /^ {6}create: post \/user\n/mu,
  /^ {6}create_with_array: .*\n/mu,
  /^ {6}create_with_list: .*\n/mu,
  /^ {6}logout: .*\n/mu,
];

/** Writing, checking and testing two SDKs: well within fifteen minutes, offline. */
const buildTimeoutMs = 900_000;

/**
 * Brief acceptance of task 1313: Petstore v3 builds Python and Go with `--skip-unsupported` on
 * 0.1.3's writers, through the real composition root, with the Go checks on the seeded offline
 * module cache.
 */
describe('build --skip-unsupported on Petstore v3', () => {
  const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-skip-unsupported-petstore-'));

  beforeAll(() => {
    requireGoModuleCache(repositoryRoot);
    for (const [name, value] of Object.entries(planGoSeed(repositoryRoot).offlineEnv)) {
      vi.stubEnv(name, value);
    }
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    rmSync(scratchRoot, { recursive: true, force: true });
  });

  it(
    'builds Python and Go, leaving out what each cannot write yet',
    async () => {
      const workspace = join(scratchRoot, 'petstore');
      cpSync(petstoreDirectory, workspace, { recursive: true });
      cpSync(join(petstoreDirectory, 'openapi3.yaml'), join(workspace, 'openapi.yml'));
      const config = readFileSync(join(workspace, 'stainless.yml'), 'utf8')
        .replace(/^(\s{4}api_key:.*\n)/mu, `$1${petstoreOAuthOption}`)
        .replace(/^ {2}typescript: .*\n/mu, petstoreTargets);
      writeFileSync(
        join(workspace, 'stainless.yml'),
        petstoreExcludedMethods.reduce((text, method) => text.replace(method, ''), config),
      );
      mkdirSync(join(workspace, '.stainless'));
      writeFileSync(
        join(workspace, '.stainless', 'workspace.json'),
        JSON.stringify({
          targets: { python: { output_path: '../out/python' }, go: { output_path: '../out/go' } },
        }),
      );
      const core = createStainlexCore({
        clock: { now: () => new Date(0) },
        random: { nextFloat: () => 0.5 },
      });

      const outcome = await core.build({
        ...createAcmeBuildRequest(workspace),
        isTestStepSkipped: false,
        isSkippingUnsupported: true,
      });

      expect(
        outcome.diagnostics.filter(({ severity }) => severity === DiagnosticSeverity.error),
      ).toEqual([]);
      expect(outcome.error).toBeNull();
      expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['python', 'go']);
      expect(outcome.skippedMembers?.map(({ target, name }) => `${target}:${name}`)).toEqual([
        'python:pets.retrieve',
        'python:store.place_order',
        'python:store.retrieve_order',
        'go:pets.retrieve',
        'go:store.inventory',
        'go:store.retrieve_order',
      ]);
      expect(outcome.isFailing).toBe(false);
    },
    buildTimeoutMs,
  );
});
