import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildClientCoreModel } from '../../test/fixture-model.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The scripts and the CI file, in the order the writer writes them. */
const scriptPaths: readonly string[] = [
  '.github/workflows/ci.yml',
  'scripts/bootstrap',
  'scripts/format',
  'scripts/lint',
  'scripts/mock',
  'scripts/test',
];

describe('GoScriptsService (M5b task 466): scripts and the CI file', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let files: Map<string, IOutputFile>;

  /** A written file's content. */
  const read = (path: string): string => files.get(path)?.content ?? '';

  beforeAll(async () => {
    const model = await buildClientCoreModel(repositoryRoot, GoSurface.v1);
    const written = await goWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
    files = new Map(
      written.filter(({ path }) => scriptPaths.includes(path)).map((file) => [file.path, file]),
    );
  });

  it('writes the five scripts executable and the CI file not, as A, K and O have them', () => {
    expect([...files.keys()]).toEqual(scriptPaths);
    expect(
      scriptPaths.map((path) => ({ path, isExecutable: files.get(path)?.isExecutable === true })),
    ).toEqual(scriptPaths.map((path) => ({ path, isExecutable: path.startsWith('scripts/') })));
    for (const path of scriptPaths.slice(1)) {
      expect(read(path)).toMatch(
        /^#!\/usr\/bin\/env bash\n\nset -e\n\ncd "\$\(dirname "\$0"\)\/\.\."\n/u,
      );
    }
  });

  it('bootstraps with go mod tidy -e after the optional Homebrew step (O scripts/bootstrap)', () => {
    expect(read('scripts/bootstrap')).toContain('brew bundle check >/dev/null 2>&1 || {');
    expect(read('scripts/bootstrap')).toMatch(
      /echo "==> Installing Go dependencies…"\n\ngo mod tidy -e\n$/u,
    );
  });

  it('formats with gofmt -s -w and lints with go build and a test compile (O scripts/format, scripts/lint)', () => {
    expect(read('scripts/format')).toMatch(/echo "==> Running gofmt -s -w"\ngofmt -s -w \.\n$/u);
    expect(read('scripts/lint')).toMatch(
      /echo "==> Running Go build"\ngo build \.\/\.\.\.\n\necho "==> Checking tests compile"\ngo test -run=\^\$ \.\/\.\.\.\n$/u,
    );
  });

  it('mocks with Steady @stdy/cli@0.22.1 and the query settings (here the defaults) as validator flags, as O does', () => {
    expect(read('scripts/mock')).toContain('npm exec --package=@stdy/cli@0.22.1 -- steady');
    expect(read('scripts/mock')).toContain(
      '--validator-query-array-format=comma --validator-form-array-format=comma --validator-query-object-format=brackets --validator-form-object-format=brackets',
    );
  });

  it('starts the mock unless TEST_API_BASE_URL is set, then runs go test (O scripts/test)', () => {
    expect(read('scripts/test')).toContain('function is_overriding_api_base_url() {');
    expect(read('scripts/test')).toContain('  ./scripts/mock --daemon\n');
    expect(read('scripts/test')).toMatch(/echo "==> Running tests"\ngo test \.\/\.\.\. "\$@"\n$/u);
    expect(read('scripts/test')).not.toContain('PYDANTIC');
  });

  it('writes a CI file with a lint and a test job on Go from go.mod, and no hosted build job', () => {
    const ci = read('.github/workflows/ci.yml');

    const jobs = ci.split('\njobs:\n')[1] ?? '';

    expect([...jobs.matchAll(/^ {2}(\w+):$/gmu)].map(([, job]) => job)).toEqual(['lint', 'test']);
    expect(ci).not.toMatch(/upload-artifact|depot|id-token|matrix|stainless/iu);
  });

  it("writes the lint and test jobs as H's and O's ci.yml has them, less the hosted runner (O ci.yml:49-82@f279718)", () => {
    const steps = (name: string, spaced: boolean): string[] => [
      `  ${name}:`,
      '    timeout-minutes: 10',
      `    name: ${name}`,
      '    runs-on: ubuntu-latest',
      "    if: github.event_name == 'push' || github.event.pull_request.head.repo.fork",
      ...(spaced ? [''] : []),
      '    steps:',
      '      - uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd # v6.0.2',
      '',
      '      - name: Setup go',
      '        uses: actions/setup-go@40f1582b2485089dde7abd97c1529aa768e1baff # v5.6.0',
      '        with:',
      '          go-version-file: ./go.mod',
      '',
    ];

    expect(read('.github/workflows/ci.yml')).toBe(
      [
        'name: CI',
        'on:',
        '  push:',
        '    branches:',
        "      - '**'",
        '  pull_request:',
        '',
        'jobs:',
        ...steps('lint', true),
        '      - name: Run lints',
        '        run: ./scripts/lint',
        ...steps('test', false),
        '      - name: Bootstrap',
        '        run: ./scripts/bootstrap',
        '',
        '      - name: Run tests',
        '        run: ./scripts/test',
        '',
      ].join('\n'),
    );
  });
});
