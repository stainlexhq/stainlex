import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ArrayFormat, type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import {
  GoNamingService,
  GoSourceService,
  UnfilledTemplateSlotException,
} from '@stainlex/target-go/naming';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { cliRuntimeProvenance } from '../constants/cli-runtime-provenance.constant.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';
import { buildCliWriteContext } from '../test-support/cli-write-context.spec-support.js';
import { CliClientOptionsService } from './cli-client-options.service.js';
import { CliRuntimeFilesService } from './cli-runtime-files.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/cli/', import.meta.url),
);
const goSourceService = new GoSourceService();
const clientOptionsService = new CliClientOptionsService(
  new GoNamingService(new ModelNamingService()),
);
const clientOptionsPath = 'pkg/cmd/clientoptions.go';
let model: ISdkModel;
let context: ICliWriteContext;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['go', 'cli']);
  context = buildCliWriteContext(model);
});

describe('the shipped CLI runtime (M10 task 803)', () => {
  const service = new CliRuntimeFilesService(goSourceService, clientOptionsService);

  /** The text of one file of a CLI. */
  const read = (path: string, source: ICliWriteContext = context): string =>
    service.listFiles(source).find((file) => file.path === path)?.content ?? '';

  it('fills every slot', () => {
    const { modulePath, sdkModulePath } = context.identity;

    for (const { content } of service.listFiles(context)) {
      expect(content).not.toMatch(/stainlex\.invalid|\{\{\w+\}\}/u);
    }
    expect(read('pkg/cmd/flagoptions.go')).toContain(`"${modulePath}/internal/requestflag"`);
    expect(read('pkg/cmd/cmdutil.go')).toContain(`"${sdkModulePath}/option"`);
  });

  it.each([
    [ArrayFormat.comma, 'FormatComma'],
    [ArrayFormat.repeat, 'FormatRepeat'],
    [ArrayFormat.indices, 'FormatIndicesBrackets'],
    [ArrayFormat.brackets, 'FormatBrackets'],
  ])('writes a list in a multipart body as %s asks', (arrayFormat, name) => {
    const changed = { ...model, multipartSettings: { ...model.multipartSettings, arrayFormat } };

    expect(read('pkg/cmd/flagoptions.go', { ...context, model: changed })).toContain(
      `\nconst multipartArrayFormat = apiform.${name}\n`,
    );
  });

  it('names a source for every runtime file, and none for a file that is gone', () => {
    const shipped = service.listFiles(context).map(({ path }) => path);

    expect(cliRuntimeProvenance.map(({ path }) => path)).toEqual(
      shipped.filter((path) => path !== clientOptionsPath),
    );
    for (const { citation, path } of cliRuntimeProvenance) {
      expect(citation, path).not.toBe('');
    }
  });

  it('includes the file that tells the runtime of the API’s client', () => {
    expect(read(clientOptionsPath)).toBe(clientOptionsService.buildFile(context).content);
  });
});

describe('CliRuntimeFilesService (M10 task 803)', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-cli-runtime-files-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Lists a CLI's files from a runtime of the given files. */
  function listFiles(files: Readonly<Record<string, string>>): Map<string, string> {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    const service = new CliRuntimeFilesService(goSourceService, clientOptionsService, root);
    return new Map(service.listFiles(context).map(({ path, content }) => [path, content]));
  }

  it('lists files by path, with LF line ends and without the runtime’s own tests', () => {
    const files = listFiles({
      'pkg/cmd/suggest.go': 'package cmd\r\n',
      'pkg/a.go': 'package pkg\n',
      'internal/x/x_test.go': 'package x\n',
      'internal/x/x.go': 'package x\n',
    });

    expect([...files.keys()]).toEqual([
      'internal/x/x.go',
      'pkg/a.go',
      clientOptionsPath,
      'pkg/cmd/suggest.go',
    ]);
    expect(files.get('pkg/cmd/suggest.go')).toBe('package cmd\n');
  });

  it('fills the binary’s name in a file that is not Go', () => {
    expect(listFiles({ 'x.fish': 'complete -c {{binary}}\n' }).get('x.fish')).toBe(
      `complete -c ${context.identity.binaryName}\n`,
    );
  });

  it('sorts imports again once the module paths are filled', () => {
    const { modulePath, sdkModulePath } = context.identity;
    const paths = [`${modulePath}/internal/x`, `${sdkModulePath}/option`, 'github.com/zz/zz'];
    const source =
      'package x\n\nimport (\n\t"github.com/zz/zz"\n\t"stainlex.invalid/runtime/option"\n\t"stainlex.invalid/cli/internal/x"\n)\n';

    expect(listFiles({ 'x.go': source }).get('x.go')).toBe(
      `package x\n\nimport (\n${paths
        .sort()
        .map((path) => `\t"${path}"`)
        .join('\n')}\n)\n`,
    );
  });

  it.each([
    ['name in braces', 'const x = "{{unknown}}"\n', 'unknown'],
    ['module path', 'import "stainlex.invalid/other/x"\n', 'stainlex.invalid/other'],
  ])('refuses an unfilled %s', (_kind, content, slotName) => {
    expect(() => listFiles({ 'x.go': content })).toThrow(
      new UnfilledTemplateSlotException(slotName),
    );
  });
});
