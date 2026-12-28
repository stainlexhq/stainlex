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

/** Every Go edition F23 lists: the initial one and the three later ones (editions reference). */
const goEditions: readonly string[] = [
  'go.2025-10-08',
  'go.2026-2-3',
  'go.2026-03-10',
  'go.2026-04-15',
];

/** The only timeout `client-core` configures: `cards.export`'s own `default_request_options`. */
const methodTimeoutCall = 'option.WithRequestTimeout(2000 * time.Millisecond)';

/**
 * F20 acceptance 4, on the Go side: a Go SDK pinned to any Go edition has no default timeout (Go has
 * none, F23; `go.2026-04-15` is the one that F20 says keeps it that way). The generated files never
 * name a timeout of the client's own: `client-core` has the contract's 60 s default, and the only
 * `WithRequestTimeout` written is the one method's configured 2000 ms.
 *
 * @remarks
 * - **The writer's output does not vary by edition today:** no Go edition changes anything it
 *   writes for `client-core` (`go.2026-04-15` switches on `goNullableMapItems`, which changes no
 *   written output here). The four-edition loop therefore guards against a future edition-dependent
 *   default timeout rather than proving a present difference.
 * - The default is detected two ways: any `option.WithRequestTimeout` call besides the method's own,
 *   and any timeout in `client.go`'s `DefaultClientOptions`, the client's default request options.
 * - "Only a stainlex-defined edition adds the 60 s default" is re-owned to F3 (design decision 5).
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

  it.each(goEditions.flatMap((edition) => [`${edition} v1`, `${edition} v2`]))(
    'writes no default timeout under %s',
    async (editionAndSurface) => {
      const [edition, surface] = editionAndSurface.split(' ');
      const stagedDirectory = mkdtempSync(join(root, 'client-core-'));
      cpSync(fixtureDirectory, stagedDirectory, { recursive: true });
      const configPath = join(stagedDirectory, 'stainless.yml');
      let config = yamlEditService.setIn(
        readFileSync(configPath, 'utf8'),
        ['targets', 'go', 'edition'],
        edition,
      );
      if (surface === 'v2') {
        config = yamlEditService.setIn(config, ['targets', 'go', 'options', 'enable_v2'], true);
      }
      writeFileSync(configPath, config);
      const model = await buildFixtureModel(stagedDirectory, ['go']);

      const files = await goModule.goWriter.write(model, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      });
      const timeoutCalls = files
        .filter(({ path }) => path.endsWith('.go'))
        .flatMap(({ path, content }) =>
          [...content.matchAll(/option\.WithRequestTimeout\([^)]*\)/gu)].map(([call]) => ({
            isClientFile: path === 'client.go',
            call,
          })),
        );

      expect(timeoutCalls).toEqual([{ isClientFile: false, call: methodTimeoutCall }]);

      const clientFile = files.find(({ path }) => path === 'client.go');
      const defaultOptions = /func DefaultClientOptions\(\)[\s\S]*?\n\}\n/u.exec(
        clientFile?.content ?? '',
      );
      expect(defaultOptions).not.toBeNull();
      expect(defaultOptions?.[0]).not.toMatch(/timeout/iu);
      expect(clientFile?.content).not.toMatch(/RequestTimeout|context\.WithTimeout/u);
    },
  );
});
