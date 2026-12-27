import type { IJsonObject } from '@stainlex/config';
import { SpecPointerService } from '@stainlex/openapi';
import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { MissingPackageNameException } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import { createTypeScriptWriter } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';
import { createArtefactsModule } from '../artefacts.module.js';
import { loadAcmeFixture } from './acme-fixture.spec-support.js';

const acmeFixture = await loadAcmeFixture();

describe('ReadmeFileService', () => {
  const { model } = acmeFixture;
  const typeScriptWriter = createTypeScriptWriter(new ModelNamingService());
  const { readmeFileService } = createArtefactsModule(
    typeScriptWriter.languageProfile,
    new SpecPointerService(),
  );
  const readme = readmeFileService.build(model);

  it('is README.md titled "Acme TypeScript API Library", with the docs link and install command', () => {
    expect(readme.path).toBe('README.md');
    expect(readme.content.startsWith('# Acme TypeScript API Library\n')).toBe(true);
    expect(readme.content).toContain('[https://docs.acme.example](https://docs.acme.example)');
    expect(readme.content).toContain('```sh\nnpm install acme\n```');
  });

  it("README usage block calls client.accounts.create({ name: 'Jane' }) from the model's README example", () => {
    const usage = readme.content.split('## Usage')[1]?.split('## Handling errors')[0] ?? '';

    expect(usage).toContain("import Acme from 'acme';");
    expect(usage).toContain(
      "process.env['ACME_API_KEY'], // This is the default and can be omitted",
    );
    expect(usage).toContain("const response = await client.accounts.create({ name: 'Jane' });");
  });

  it('reuses the example call in the error, retry and timeout sections, and takes defaults from the SDK model', () => {
    expect(readme.content).toContain(
      "const response = await client.accounts.create({ name: 'Jane' }).catch(async (err) => {",
    );
    expect(readme.content).toContain(
      "await client.accounts.create({ name: 'Jane' }, { maxRetries: 5 });",
    );
    expect(readme.content).toContain(
      "await client.accounts.create({ name: 'Jane' }, { timeout: 5 * 1000 });",
    );
    expect(readme.content).toContain('automatically retried 2 times by default');
    expect(readme.content).toContain('Requests time out after 60 seconds by default');
  });

  it('documents only what the SDK has: no streaming, webhooks or pagination for the M0 runtime', () => {
    for (const heading of ['Pagination', 'Streaming', 'Webhooks']) {
      expect(readme.content).not.toContain(heading);
    }
  });

  it('writes the same bytes on every run', () => {
    expect(readmeFileService.build(model)).toEqual(readme);
  });

  it('writes a README with no method call when the SDK model has no README example', () => {
    const content = readmeFileService.build({ ...model, readmeExamples: [] }).content;

    expect(content).not.toContain('client.accounts');
    expect(content).toContain('const client = new Acme({');
  });

  it('writes no docs link when the SDK model has none', () => {
    expect(readmeFileService.build({ ...model, docsUrl: null }).content).not.toContain(
      'documentation can be found',
    );
  });

  /** The fixture's model with one README example calling `accounts.<methodName>`. */
  function withExample(methodName: string, params: IJsonObject): ISdkModel {
    return {
      ...model,
      readmeExamples: [
        {
          name: 'default',
          resourcePath: ['accounts'],
          methodName,
          params,
          responseProperty: null,
          assignTo: null,
          fileParam: null,
          filePath: null,
          exampleProperties: null,
        },
      ],
    };
  }

  it('renders positional arguments before the params object', () => {
    expect(
      readmeFileService.build(withExample('retrieve', { account_id: 'acc_1' })).content,
    ).toContain("const response = await client.accounts.retrieve('acc_1');");
  });

  it('fails as an internal fault when an example misses a positional value the model promised (m1)', () => {
    expect(() => readmeFileService.build(withExample('retrieve', {}))).toThrow(
      'The call to accounts.retrieve gives no account_id',
    );
  });

  it("escapes quotes and backslashes in an example's string values", () => {
    expect(
      readmeFileService.build(withExample('create', { name: "Jane's \\ name" })).content,
    ).toContain("client.accounts.create({ name: 'Jane\\'s \\\\ name' })");
  });

  it('renders nested object, array and null values in an example as TypeScript literals', () => {
    const nested = withExample('create', {
      name: 'Jane',
      nickname: { 'x-tag': [1, true, null], empty: {} },
    });

    expect(readmeFileService.build(nested).content).toContain(
      "client.accounts.create({ name: 'Jane', nickname: { 'x-tag': [1, true, null], empty: {} } })",
    );
  });

  describe('the tree-shaking section (F21, M5c task 507)', () => {
    const treeShakableModel: ISdkModel = {
      ...model,
      client: { ...model.client, isTreeShakable: true },
    };
    const treeShaking = readmeFileService
      .build(treeShakableModel)
      .content.split('### Tree shaking')[1]
      ?.split('###')[0];

    it('is left out unless enable_treeshaking is on', () => {
      expect(readme.content).not.toContain('Tree shaking');
    });

    it('comes first under Advanced usage and imports the first resource from the package', () => {
      const content = readmeFileService.build(treeShakableModel).content;

      expect(content.indexOf('## Advanced usage')).toBeLessThan(
        content.indexOf('### Tree shaking'),
      );
      expect(treeShaking).toContain("import { createClient } from 'acme/tree-shakable';");
      expect(treeShaking).toContain("import { Accounts } from 'acme/resources/accounts';");
      expect(treeShaking).toContain('resources: [Accounts],');
      expect(treeShaking).toContain('`BaseAccounts`');
      expect(treeShaking).toContain('`PartialAcme`');
    });

    it("shows the README example's call, since it calls the first resource", () => {
      expect(treeShaking).toContain("await client.accounts.create({ name: 'Jane' });");
    });

    it('shows no call when no README example is configured', () => {
      const withoutExample = readmeFileService
        .build({ ...treeShakableModel, readmeExamples: [] })
        .content.split('### Tree shaking')[1]
        ?.split('###')[0];

      expect(withoutExample).not.toContain('await client.');
    });
  });

  it('fails clearly when the SDK model names no package for the typescript target', () => {
    expect(() => readmeFileService.build({ ...model, targetPackages: [] })).toThrow(
      MissingPackageNameException,
    );
  });
});
