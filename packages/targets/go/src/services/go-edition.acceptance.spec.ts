import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createGoModule } from '../go.module.js';
import type { IGoModule } from '../interfaces/i-go-module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const fixtureDirectory = join(repositoryRoot, 'packages/conformance/fixtures/client-core');
const yamlEditService = new YamlEditService();

/** Every Go edition Stainless defined: the initial one and the three later ones (editions reference). */
const stainlessGoEditions: readonly string[] = [
  'go.2025-10-08',
  'go.2026-2-3',
  'go.2026-03-10',
  'go.2026-04-15',
];

/** The only timeout `client-core` configures: `cards.export`'s own `default_request_options`. */
const methodTimeoutCall = 'option.WithRequestTimeout(2000 * time.Millisecond)';

/** The Go edition stainlex defines, the only one with a default timeout (F3). */
const stainlexGoEdition = 'go.2027-01-01';

/** The runtime file that holds the default timeout, which only that edition ships. */
const defaultTimeoutPath = 'internal/requestconfig/defaulttimeout.go';

/**
 * F20 acceptance 4, on the Go side: a Go SDK pinned to any Stainless Go edition has no default timeout (Go has
 * none, F23; `go.2026-04-15` is the one that F20 says keeps it that way). The generated files never
 * name a timeout of the client's own: `client-core` has the contract's 60 s default, and the only
 * `WithRequestTimeout` written is the one method's configured 2000 ms.
 *
 * @remarks
 * - **The writer's output is the same under Stainless's four editions:** none changes anything it
 *   writes for `client-core` (`go.2026-04-15` switches on `goNullableMapItems`, which changes no
 *   written output here). `go.2027-01-01`, stainlex's own, is the one that differs.
 * - The default is detected two ways: any `option.WithRequestTimeout` call besides the method's own,
 *   and any timeout in `client.go`'s `DefaultClientOptions`, the client's default request options.
 * - What the default does in a running SDK is `go-default-timeout.process.spec.ts`.
 * `timeouts/f12-acceptance-6` passing for Go is asserted in `m5-go-conformance.e2e.spec.ts`.
 */
describe('f20-acceptance-4 (go editions)', () => {
  let root: string;
  let goModule: IGoModule;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-edition-'));
    const { yamlSourceService } = createSourcePositionsModule();
    const { modelNamingService } = createSdkModelModule(
      createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
      createConfigModule(yamlSourceService),
    );
    goModule = createGoModule(modelNamingService);
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Writes `client-core`'s Go SDK under one edition.
   *
   * @param edition - `targets.go.edition`, or `null` to leave the key out.
   * @param surface - `v1` or `v2`.
   * @param options - more `targets.go.options` keys.
   * @returns each file's content by its path.
   */
  async function writeSdk(
    edition: string | null,
    surface: string,
    options: Readonly<Record<string, boolean>> = {},
  ): Promise<Map<string, string>> {
    const stagedDirectory = mkdtempSync(join(root, 'client-core-'));
    cpSync(fixtureDirectory, stagedDirectory, { recursive: true });
    const configPath = join(stagedDirectory, 'stainless.yml');
    let config = readFileSync(configPath, 'utf8');
    if (edition !== null) {
      config = yamlEditService.setIn(config, ['targets', 'go', 'edition'], edition);
    }
    for (const [name, value] of Object.entries({
      ...options,
      ...(surface === 'v2' ? { enable_v2: true } : {}),
    })) {
      config = yamlEditService.setIn(config, ['targets', 'go', 'options', name], value);
    }
    writeFileSync(configPath, config);
    const files = await goModule.goWriter.write(await buildFixtureModel(stagedDirectory, ['go']), {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    return new Map(files.map(({ path, content }) => [path, content]));
  }

  it.each(stainlessGoEditions.flatMap((edition) => [`${edition} v1`, `${edition} v2`]))(
    'writes no default timeout under %s',
    async (editionAndSurface) => {
      const [edition = '', surface = ''] = editionAndSurface.split(' ');

      const files = await writeSdk(edition, surface);
      const timeoutCalls = [...files]
        .filter(([path]) => path.endsWith('.go'))
        .flatMap(([path, content]) =>
          [...content.matchAll(/option\.WithRequestTimeout\([^)]*\)/gu)].map(([call]) => ({
            isClientFile: path === 'client.go',
            call,
          })),
        );

      expect(timeoutCalls).toEqual([{ isClientFile: false, call: methodTimeoutCall }]);
      expect(files.has(defaultTimeoutPath)).toBe(false);

      const clientFile = files.get('client.go') ?? '';
      const defaultOptions = /func DefaultClientOptions\(\)[\s\S]*?\n\}\n/u.exec(clientFile);
      expect(defaultOptions).not.toBeNull();
      expect(defaultOptions?.[0]).not.toMatch(/timeout/iu);
      expect(clientFile).not.toMatch(/RequestTimeout|context\.WithTimeout/u);
    },
  );

  it.each(['v1', 'v2'])(
    'changes only the client and the retry wait, and adds one runtime file, under the stainlex edition, and the opt-out changes nothing (%s)',
    async (surface) => {
      const unnamed = await writeSdk(null, surface);
      const stainlexDefined = await writeSdk(stainlexGoEdition, surface);
      const optedOut = await writeSdk(stainlexGoEdition, surface, {
        default_request_timeout: false,
      });
      const changedPaths = [...stainlexDefined.keys()].filter(
        (path) => stainlexDefined.get(path) !== unnamed.get(path),
      );

      expect(changedPaths.sort()).toEqual([
        'client.go',
        defaultTimeoutPath,
        'internal/requestconfig/requestconfig.go',
      ]);
      expect(stainlexDefined.size).toBe(unnamed.size + 1);
      expect(stainlexDefined.get('client.go')).toContain(
        'defaults := []option.RequestOption{option.WithHTTPClient(defaultHTTPClient()), requestconfig.WithDefaultRequestTimeout(), ',
      );
      expect(stainlexDefined.get(defaultTimeoutPath)).toContain(
        'const defaultRequestTimeout = 60000 * time.Millisecond',
      );
      expect(optedOut).toEqual(unnamed);
    },
  );
});
