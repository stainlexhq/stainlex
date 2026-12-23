import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const goTestsDirectory = fileURLToPath(new URL('../../test/go-tests/', import.meta.url));
const toolchain = new ToolchainService(new EnvService());
const context = { generatorVersion: '0.0.0-test' };

/** The conformance fixture whose `link_page` reads its next URL from the `Link` header. */
const linkFixture = join(
  repositoryRoot,
  'packages/conformance/fixtures/pagination-cursor-url-header',
);

/** The Go test run beside each SDK: a comma in a target, two next links, a bare value, no next. */
const linkTestFile = 'link_header_pagination_test.go';

describe('the Go Link-header next URL, read as TypeScript reads it (PG-1, U-28)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-link-header-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each(['v1', 'v2'])(
    'pages a Link target with a comma, the first of two next links and a bare value on %s',
    { timeout: goColdBuildTimeoutMs },
    async (surface) => {
      requireGoModuleCache(repositoryRoot);
      const fixture = mkdtempSync(join(root, 'fixture-'));
      cpSync(linkFixture, fixture, { recursive: true });
      const configPath = join(fixture, 'stainless.yml');
      const options = surface === 'v2' ? ', enable_v2: true' : '';
      writeFileSync(
        configPath,
        readFileSync(configPath, 'utf8').replace(
          /targets:[\s\S]*$/,
          `targets:\n  go: { package_name: linkco, options: { go_module_path_override: example.invalid/linkco-go${options} } }\n`,
        ),
      );
      const model = await buildFixtureModel(fixture, ['go']);
      const directory = mkdtempSync(join(root, 'sdk-'));
      for (const file of await goWriter.write(model, context)) {
        mkdirSync(dirname(join(directory, file.path)), { recursive: true });
        writeFileSync(join(directory, file.path), file.content);
      }
      writeFileSync(
        join(directory, linkTestFile),
        readFileSync(join(goTestsDirectory, linkTestFile), 'utf8'),
      );

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      const output = await runGoOffline(directory, [
        'test',
        '-count=1',
        '-v',
        '-run',
        'TestLink',
        '.',
      ]);
      for (const name of [
        'TestLinkTargetWithACommaIsReadWhole',
        'TestLinkFirstNextWins',
        'TestLinkBareValueIsTheURL',
        'TestLinkWithoutNextStops',
      ]) {
        expect(output).toContain(`--- PASS: ${name}`);
      }
    },
  );
});
