import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { SpecPointerService } from '@stainlex/openapi';
import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildConformanceFixtureModel,
  buildFixtureModel,
  createTestPythonModule,
} from '../../../targets/python/src/test-support/readme-pipeline.spec-support.js';
import { createArtefactsModule } from '../artefacts.module.js';

const clientCoreDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/target-python/client-core/', import.meta.url),
);
const readmeDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/readme/', import.meta.url),
);

/** The pinned H README, read from the reference cache when it is seeded. */
const honchoReadme = fileURLToPath(
  new URL(
    '../../../../test/reference/.cache/honcho-python-core-9be4f056-source/README.md',
    import.meta.url,
  ),
);

/** Gives a model the Python package a README installs, as `targets.python.package_name` would. */
function withPythonPackages(model: ISdkModel): ISdkModel {
  return {
    ...model,
    pythonTarget: { target: 'python', packageName: 'acme' },
    targetPackages: [
      {
        target: 'python',
        packageName: 'acme',
        directory: '.',
        registries: [],
        releaseAssetPattern: null,
      },
    ],
  };
}

/** Lists the headings of a README, leaving out the comments of its code blocks. */
function listHeadings(readme: string): string[] {
  return readme
    .replace(/```[\s\S]*?```/g, '')
    .split('\n')
    .filter((line) => /^#{1,6} /.test(line));
}

describe('the Python README and api.md', () => {
  const { pythonWriter } = createTestPythonModule();
  const { readmeFileService, apiMdFileService } = createArtefactsModule(
    pythonWriter.languageProfile,
    new SpecPointerService(),
  );
  let clientCore: ISdkModel;

  beforeAll(async () => {
    clientCore = await buildFixtureModel(clientCoreDirectory, ['python']);
  });

  it("has O's headings in O's order on client-core, ending with Contributing (O README.md@b90fe1f, I README.md:446@12b6674)", () => {
    expect(listHeadings(readmeFileService.build(clientCore).content)).toEqual([
      '# Acme Python API library',
      '## Documentation',
      '## Installation',
      '## Usage',
      '## Async usage',
      '### With aiohttp',
      '## Using types',
      '## Handling errors',
      '### Retries',
      '### Timeouts',
      '## Advanced',
      '### Logging',
      '### How to tell whether `None` means `null` or missing',
      '### Accessing raw response data (e.g. headers)',
      '#### `.with_streaming_response`',
      '### Making custom/undocumented requests',
      '#### Undocumented endpoints',
      '#### Undocumented request params',
      '#### Undocumented response properties',
      '### Configuring the HTTP client',
      '### Managing HTTP resources',
      '## Versioning',
      '### Determining the installed version',
      '## Requirements',
      '## Contributing',
    ]);
  });

  it("opens with the readme_title as H does (H README.md:1,6@9be4f056): '# honcho-ai API library' and the title as the subject", () => {
    const titled = { ...clientCore, readme: { ...clientCore.readme, pythonTitle: 'honcho-ai' } };

    const lines = readmeFileService.build(titled).content.split('\n');

    expect(lines[0]).toBe('# honcho-ai API library');
    expect(lines.find((line) => line.startsWith('The '))).toContain(
      'The honcho-ai library provides convenient access to the Acme REST API',
    );
  });

  it.skipIf(!existsSync(honchoReadme))(
    'writes the first eight lines of H README.md for its readme_title (H README.md:1-8@9be4f056)',
    () => {
      const titled = { ...clientCore, readme: { ...clientCore.readme, pythonTitle: 'honcho-ai' } };
      // The pin's PyPI distribution is `honcho-core` (its project_name), not the title `honcho-ai`.
      const generated = readmeFileService
        .build(titled)
        .content.split('\n')
        .slice(0, 8)
        .map((line) =>
          line
            .replaceAll('Acme', 'Honcho')
            .replace(/\/(v|project)\/acme/gu, '/$1/honcho-core')
            .replace(/\/acme\.svg/gu, '/honcho-core.svg'),
        );

      const pinned = readFileSync(honchoReadme, 'utf8').split('\n').slice(0, 8);

      const normaliseVersion = (line: string): string =>
        line.replace(/Python \d+\.\d+\+/u, 'Python <min>+');
      expect(generated.map(normaliseVersion)).toEqual(pinned.map(normaliseVersion));
    },
  );

  it("writes O's usage text with the SDK's names", () => {
    const { content } = readmeFileService.build(clientCore);
    expect(content).toContain('```sh\n# install from PyPI\npip install acme\n```');
    expect(content).toContain(
      'import os\nfrom acme import Acme\n\nclient = Acme(\n    api_key=os.environ.get("ACME_API_KEY"),  # This is the default and can be omitted\n)\n',
    );
    expect(content).toContain(
      'Simply import `AsyncAcme` instead of `Acme` and use `await` with each API call:',
    );
    expect(content).toContain(
      'You can enable logging by setting the environment variable `ACME_LOG` to `info`.',
    );
    expect(content).toContain('Python 3.9 or higher.');
    expect(content).toContain('By default requests time out after 1 minute.');
    expect(content).not.toContain('\r');
  });

  it('has a pagination section only where a method is paginated (basic is, client-core is not), and the three conditional sections where the SDK has them', async () => {
    const basic = withPythonPackages(await buildConformanceFixtureModel('basic'));
    expect(readmeFileService.build(basic).content).toContain('## Pagination');
    expect(readmeFileService.build(clientCore).content).not.toContain('## Pagination');
    const readme = readmeFileService.build(
      withPythonPackages(await buildFixtureModel(readmeDirectory, ['python'])),
    ).content;
    const headings = listHeadings(readme);
    expect(headings).toContain('## Pagination');
    expect(headings).toContain('## Nested params');
    expect(headings).toContain('## File uploads');
    expect(headings.indexOf('## Pagination')).toBeLessThan(headings.indexOf('## Handling errors'));
    expect(readme).toContain('async for card in client.cards.list():');
    expect(readme).toContain('client.with_options(max_retries=5).cards.replace(');
  });

  it('prints the response_property of the nested_params example, and nothing without one (F46, T4)', async () => {
    const model = withPythonPackages(await buildFixtureModel(readmeDirectory, ['python']));
    const renderNested = (responseProperty: string | null): string => {
      const readmeExamples = model.readmeExamples.map((example) =>
        example.name === 'nested_params' ? { ...example, responseProperty } : example,
      );
      const { content } = readmeFileService.build({ ...model, readmeExamples });
      return content.split('## Nested params\n')[1]?.split('\n## ')[0] ?? '';
    };

    expect(renderNested('label')).toMatch(
      /response = client\.cards\.replace\([\s\S]*\)\nprint\(response\.label\)/u,
    );
    expect(renderNested(null)).not.toContain('print(');
  });

  it('writes api.md in the Python form: no title, a Types fence, a Methods line', () => {
    const { content } = apiMdFileService.build(clientCore);
    expect(content.startsWith('# Cards\n')).toBe(true);
    expect(content).toContain('Types:\n\n```python\nfrom acme.types import Card\n```');
    expect(content).toContain(
      '- <code title="get /cards/{card_id}">client.cards.<a href="./src/acme/resources/cards.py">retrieve</a>(card_id) -> <a href="./src/acme/types/card.py">Card</a></code>',
    );
  });
});

describe('the Python api.md of a paginated SDK', () => {
  const { pythonWriter } = createTestPythonModule();
  const { apiMdFileService } = createArtefactsModule(
    pythonWriter.languageProfile,
    new SpecPointerService(),
  );

  it("shows a paginated method's page of its item, linked to the item's file (L api.md:41@a345491)", async () => {
    const basic = withPythonPackages(await buildConformanceFixtureModel('basic'));
    expect(apiMdFileService.build(basic).content).toContain(
      '- <code title="get /accounts">client.accounts.<a href="./src/acme/resources/accounts.py">list</a>(\\*\\*<a href="src/acme/types/account_list_params.py">params</a>) -> <a href="./src/acme/types/account.py">SyncCursorPage[Account]</a></code>',
    );
  });

  it('keeps the three comment lines the pagination example has in L and H', async () => {
    const { readmeFileService } = createArtefactsModule(
      pythonWriter.languageProfile,
      new SpecPointerService(),
    );
    const readme = readmeFileService.build(
      withPythonPackages(await buildFixtureModel(readmeDirectory, ['python'])),
    );
    expect(readme.content).toContain('# Automatically fetches more pages as needed.');
    expect(readme.content).toContain('    # Do something with ');
    expect(readme.content).toContain(
      '# Iterate through items across all pages, issuing requests as needed.',
    );
  });
});

describe('the Python README raw and streaming response examples (F22, F34)', () => {
  const { pythonWriter } = createTestPythonModule();
  const { readmeFileService } = createArtefactsModule(
    pythonWriter.languageProfile,
    new SpecPointerService(),
  );

  /** Builds the readme fixture's model, with a `raw_streaming_response` example when asked. */
  async function buildModel(withOverride: boolean): Promise<ISdkModel> {
    const model = withPythonPackages(await buildFixtureModel(readmeDirectory, ['python']));
    const rawResponse = model.readmeExamples.find(({ name }) => name === 'raw_response');
    if (rawResponse === undefined || !withOverride) {
      return model;
    }
    const override = {
      ...rawResponse,
      name: 'raw_streaming_response',
      params: { card_id: 'c_stream' },
    };
    return { ...model, readmeExamples: [...model.readmeExamples, override] };
  }

  it("shows the raw_response slot's call in both examples when raw_streaming_response is not set", async () => {
    const { content } = readmeFileService.build(await buildModel(false));

    expect(content).toContain('client.cards.with_raw_response.retrieve("c1")');
    expect(content).toContain('client.cards.with_streaming_response.retrieve("c1")');
  });

  it('shows the raw_streaming_response call in the streaming example only', async () => {
    const { content } = readmeFileService.build(await buildModel(true));

    expect(content).toContain('client.cards.with_raw_response.retrieve("c1")');
    expect(content).toContain('client.cards.with_streaming_response.retrieve("c_stream")');
    expect(content).not.toContain('client.cards.with_streaming_response.retrieve("c1")');
  });

  it('links the response classes and the issues page as H does when production_repo resolves (H README.md:347,349,455@9be4f05, task 1377)', async () => {
    const model = await buildModel(false);
    const linked = {
      ...model,
      pythonTarget: {
        target: 'python',
        packageName: 'acme',
        productionRepo: 'acme-org/acme-python#main',
        repositorySlug: 'acme-org/acme-python',
      },
    } as const;
    const { content } = readmeFileService.build(linked);

    expect(content).toContain(
      'These methods return an [`APIResponse`](https://github.com/acme-org/acme-python/tree/main/src/acme/_response.py) object.',
    );
    expect(content).toContain(
      'The async client returns an [`AsyncAPIResponse`](https://github.com/acme-org/acme-python/tree/main/src/acme/_response.py) with',
    );
    expect(content).toContain(
      'please open an [issue](https://www.github.com/acme-org/acme-python/issues) with questions, bugs, or suggestions.',
    );
  });

  it('keeps the relative link and the plain invitation without a repository (UNCONFIRMED)', async () => {
    const model = await buildModel(false);
    // A bare repo no organisation files names no repository (R44).
    const bare = {
      ...model,
      pythonTarget: {
        target: 'python',
        packageName: 'acme',
        productionRepo: 'honcho-python-core',
        repositorySlug: null,
      },
    } as const;

    for (const { content } of [readmeFileService.build(model), readmeFileService.build(bare)]) {
      expect(content).toContain('[`APIResponse`](./src/acme/_response.py) object.');
      expect(content).toContain('please open an issue with questions, bugs, or suggestions.');
      expect(content).not.toContain('honcho-python-core');
    }
  });
});
