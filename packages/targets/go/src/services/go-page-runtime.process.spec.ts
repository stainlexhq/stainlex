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
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/** A conformance fixture's page run by a Go test file beside the SDK written from it. */
interface IPageRuntimeCase {
  /** The fixture under `packages/conformance/fixtures`. */
  readonly fixture: string;
  /** The Go package name, which the test file's package and imports use. */
  readonly packageName: string;
  /** The test file under `test/go-tests`. */
  readonly testFile: string;
  /** The tests `go test -run` runs, each of which must pass. */
  readonly testNames: readonly string[];
}

/**
 * The `link_page` whose next URL is read from the `Link` header (a comma in a target, two next
 * links, a bare value, no next, no query), and `search_page`'s body cursor with a body sent once.
 */
const pageRuntimeCases: readonly IPageRuntimeCase[] = [
  {
    fixture: 'pagination-cursor-url-header',
    packageName: 'linkco',
    testFile: 'link_header_pagination_test.go',
    testNames: [
      'TestLinkTargetWithACommaIsReadWhole',
      'TestLinkFirstNextWins',
      'TestLinkRelIsMatchedAsAWholeToken',
      'TestLinkRelPrefixIsNotNext',
      'TestLinkBareValueIsTheURL',
      'TestLinkWithoutNextStops',
      'TestLinkWithoutQueryStops',
    ],
  },
  {
    fixture: 'pagination-body-cursor',
    packageName: 'bodyco',
    testFile: 'body_cursor_pagination_test.go',
    testNames: ['TestBodyCursorOneShotBodyEndsWithAnError'],
  },
];

describe('the Go pages at run time: the Link-header next URL read as TypeScript reads it (PG-1, U-28), and a body sent once (ruling R43)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-page-runtime-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each(
    pageRuntimeCases.flatMap((runtimeCase) =>
      ['v1', 'v2'].map((surface) => ({ ...runtimeCase, surface })),
    ),
  )(
    'runs $testFile on $surface',
    { timeout: goColdBuildTimeoutMs },
    async ({ fixture, packageName, testFile, testNames, surface }) => {
      requireGoModuleCache(repositoryRoot);
      const fixtureCopy = mkdtempSync(join(root, 'fixture-'));
      cpSync(join(repositoryRoot, 'packages/conformance/fixtures', fixture), fixtureCopy, {
        recursive: true,
      });
      const configPath = join(fixtureCopy, 'stainless.yml');
      const options = surface === 'v2' ? ', enable_v2: true' : '';
      writeFileSync(
        configPath,
        readFileSync(configPath, 'utf8').replace(
          /targets:[\s\S]*$/,
          `targets:\n  go: { package_name: ${packageName}, options: { go_module_path_override: example.invalid/${packageName}-go${options} } }\n`,
        ),
      );
      const model = await buildFixtureModel(fixtureCopy, ['go']);
      const directory = mkdtempSync(join(root, 'sdk-'));
      for (const file of await goWriter.write(model, context)) {
        mkdirSync(dirname(join(directory, file.path)), { recursive: true });
        writeFileSync(join(directory, file.path), file.content);
      }
      writeFileSync(
        join(directory, testFile),
        readFileSync(join(goTestsDirectory, testFile), 'utf8'),
      );

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      const output = await runGoOffline(directory, [
        'test',
        '-count=1',
        '-v',
        '-run',
        `^(${testNames.join('|')})$`,
        '.',
      ]);
      for (const name of testNames) {
        expect(output).toContain(`--- PASS: ${name}`);
      }
    },
  );
});
