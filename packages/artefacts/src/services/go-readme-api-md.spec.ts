import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import {
  createOpenapiModule,
  NodeRemoteDocumentFetcher,
  SpecPointerService,
} from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildClientCoreModel,
  createGoModule,
  GoSurface,
} from '../../../targets/go/src/test-support/readme-pipeline.spec-support.js';
import { createArtefactsModule } from '../artefacts.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** The pinned O `api.md`, read from the reference cache when it is seeded. */
const oneBusAwayApiMd = `${repositoryRoot}test/reference/.cache/onebusaway-go-1.16.0-source/api.md`;

const { yamlSourceService } = createSourcePositionsModule();
const { modelNamingService } = createSdkModelModule(
  createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
  createConfigModule(yamlSourceService),
);
const { goWriter } = createGoModule(modelNamingService);
const { readmeFileService, apiMdFileService } = createArtefactsModule(
  goWriter.languageProfile,
  new SpecPointerService(),
);

/** Lists the headings of a README, leaving out the comments of its code blocks. */
function listHeadings(readme: string): string[] {
  return readme
    .replace(/```[\s\S]*?```/gu, '')
    .split('\n')
    .filter((line) => /^#{1,6} /u.test(line));
}

describe('the Go README and api.md (task 467)', () => {
  const models = new Map<GoSurface, ISdkModel>();

  beforeAll(async () => {
    for (const surface of [GoSurface.v1, GoSurface.v2]) {
      models.set(surface, await buildClientCoreModel(repositoryRoot, surface));
    }
  });

  const requireModel = (surface: GoSurface): ISdkModel => {
    const model = models.get(surface);
    if (model === undefined) {
      throw new Error(`no ${surface} model`);
    }
    return model;
  };

  it('opens with the readme_title in the heading and the first sentence (F34, UNCONFIRMED for Go)', () => {
    const base = requireModel(GoSurface.v1);
    const titled = { ...base, readme: { ...base.readme, goTitle: 'acme-go' } };

    const readme = readmeFileService.build(titled).content;

    expect(readme.split('\n')[0]).toBe('# acme-go API Library');
    expect(readme).toContain('The acme-go library provides convenient access to the');
  });

  const commonHeadings = [
    '# Acme Go API Library',
    '## Installation',
    '## Requirements',
    '## Usage',
    '### Request fields',
  ];
  const tailHeadings = [
    '### RequestOptions',
    '### Pagination',
    '### Errors',
    '### Timeouts',
    '### File uploads',
    '### Retries',
    '### Accessing raw response data (e.g. response headers)',
    '### Making custom/undocumented requests',
    '#### Undocumented endpoints',
    '#### Undocumented request params',
    '#### Undocumented response properties',
    '### Middleware',
    '## Semantic versioning',
    '## Contributing',
  ];

  it("has K's and O's headings in their order on v1, with no union section (K README.md@4b86a0d)", () => {
    expect(listHeadings(readmeFileService.build(requireModel(GoSurface.v1)).content)).toEqual([
      ...commonHeadings,
      '### Response objects',
      ...tailHeadings,
    ]);
  });

  it("has H's headings in H's order on v2, with the request and response unions (H README.md@8dd4897)", () => {
    expect(listHeadings(readmeFileService.build(requireModel(GoSurface.v2)).content)).toEqual([
      ...commonHeadings,
      '### Request unions',
      '### Response objects',
      '### Response Unions',
      ...tailHeadings,
    ]);
  });

  it('names the module and the package it installs, and writes no call of the SDK', () => {
    const { content } = readmeFileService.build(requireModel(GoSurface.v1));
    expect(content).toContain('"conformance.invalid/acme-go" // imported as acme');
    expect(content).toContain('This library requires Go 1.22+.');
    expect(content).toContain('`*acme.Error`');
    expect(content).not.toMatch(/client\.Cards\./u);
  });

  it('starts api.md at its first group and writes one method line per method on v1', () => {
    const { content } = apiMdFileService.build(requireModel(GoSurface.v1));
    expect(content.startsWith('# Cards\n\nResponse Types:\n\n')).toBe(true);
    expect(content).toContain(
      '\n\nResponse Types:\n\n- <a href="https://pkg.go.dev/conformance.invalid/acme-go">acme</a>.<a href="https://pkg.go.dev/conformance.invalid/acme-go#Card">Card</a>',
    );
    expect(content).toContain('\n\nMethods:\n\n- <code title="post /cards">client.Cards.');
  });

  it.skipIf(!existsSync(oneBusAwayApiMd))(
    "writes O's Agency.Get line shape for a method with a path argument (O api.md:8@f279718)",
    () => {
      const pinned = readFileSync(oneBusAwayApiMd, 'utf8')
        .split('\n')
        .find((line) => line.startsWith('- <code title="get /api/where/agency/{agencyID}.json">'));
      const expected = (pinned ?? '')
        .replaceAll('title="get /api/where/agency/{agencyID}.json"', 'title="get /cards/{card_id}"')
        .replaceAll('github.com/OneBusAway/go-sdk', 'conformance.invalid/acme-go')
        .replaceAll('AgencyService.Get">Get<', 'CardService.Get">Get<')
        .replaceAll('client.Agency.', 'client.Cards.')
        .replaceAll('AgencyGetResponse', 'Card')
        .replaceAll('agencyID', 'cardID')
        .replaceAll('onebusaway', 'acme');
      const { content } = apiMdFileService.build(requireModel(GoSurface.v1));
      expect(content.split('\n')).toContain(expected);
    },
  );

  it('writes the same entry on v2, a value of a surface-free shape (H api.md:29@8dd4897)', () => {
    const { content } = apiMdFileService.build(requireModel(GoSurface.v2));
    expect(content.split('\n')).toContain(
      '- <code title="get /cards/{card_id}">client.Cards.<a href="https://pkg.go.dev/conformance.invalid/acme-go#CardService.Get">Get</a>(ctx <a href="https://pkg.go.dev/context">context</a>.<a href="https://pkg.go.dev/context#Context">Context</a>, cardID <a href="https://pkg.go.dev/builtin#string">string</a>) (\\*<a href="https://pkg.go.dev/conformance.invalid/acme-go">acme</a>.<a href="https://pkg.go.dev/conformance.invalid/acme-go#Card">Card</a>, <a href="https://pkg.go.dev/builtin#error">error</a>)</code>',
    );
  });
});
