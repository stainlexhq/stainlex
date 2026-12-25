import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { type IOutputFile, UnwritableSdkModelException } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestPythonModule } from './python-fixture.spec-support.js';
import { TypesModuleService } from './types-module.service.js';

/** A `$shared` model a request sends, shaped like knock-python's `Condition` (task 1327). */
const sharedParamsDirectory = fileURLToPath(
  new URL('../../../../../test/fixtures/target-python/shared-params/', import.meta.url),
);

/** NP's `types/` at `bed392ec` (knock-python), when the pinned source is cached (`pnpm reference:fetch`). */
const pinnedTypesDirectory = fileURLToPath(
  new URL(
    '../../../../../test/reference/.cache/knock-python-bed392ec-source/src/knockapi/types/',
    import.meta.url,
  ),
);

/**
 * Finds a written file by its path below the package.
 *
 * @param files - the written files.
 * @param path - the path below `src/acme/`.
 * @returns its content.
 */
function requireContent(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === `src/acme/${path}`);
  if (file === undefined) {
    throw new Error(`no file ${path}`);
  }
  return file.content;
}

/**
 * Reads lines of a pinned NP file.
 *
 * @param path - the file below `types/`.
 * @param first - the first line, 1-based.
 * @param last - the last line, 1-based, included.
 * @returns the lines.
 */
function readPinnedLines(path: string, first: number, last: number): string[] {
  return readFileSync(`${pinnedTypesDirectory}${path}`, 'utf8')
    .split('\n')
    .slice(first - 1, last);
}

describe('the params twin of a $shared model (task 1327)', () => {
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    model = await buildFixtureModel(sharedParamsDirectory, ['python']);
    files = await createTestPythonModule().pythonWriter.write(model, {
      generatorVersion: '0.0.0-test',
      sdkJson: null,
      dependencyReleases: new Map(),
    });
  }, 120_000);

  it('refuses nothing', () => {
    expect(createTestPythonModule().pythonWriter.inspect(model).shapes).toEqual([]);
  });

  it('writes the twin to types/shared_params/<module>.py under the model name, beside the model in types/shared, as NP does (NP types/shared_params/condition.py:11, types/shared/condition.py:11@bed392ec)', () => {
    expect(requireContent(files, 'types/shared_params/condition.py')).toContain(
      'class Condition(TypedDict, total=False):\n    """A condition to be evaluated."""\n',
    );
    expect(requireContent(files, 'types/shared/condition.py')).toContain(
      'class Condition(BaseModel):\n',
    );
  });

  it('re-exports the twin from types/shared_params/__init__.py alone, not from types/__init__.py (NP types/shared_params/__init__.py:3, types/__init__.py:7@bed392ec)', () => {
    expect(requireContent(files, 'types/shared_params/__init__.py')).toMatch(
      /\nfrom \.condition import Condition as Condition\n$/,
    );
    expect(requireContent(files, 'types/__init__.py')).not.toContain('shared_params');
    expect(requireContent(files, 'types/__init__.py')).toContain(
      'from .shared import Condition as Condition\n',
    );
  });

  it('imports the twin into a params module from shared_params, relative to its package (NP user_set_preferences_params.py:9, recipients/preference_set_channel_setting_param.py:8@bed392ec)', () => {
    expect(requireContent(files, 'types/rule_create_params.py')).toContain(
      'from .shared_params.condition import Condition\n',
    );
    expect(requireContent(files, 'types/rule_create_params.py')).toContain(
      '    condition: Required[Condition]\n',
    );
    expect(requireContent(files, 'types/rules/version_create_params.py')).toContain(
      'from ..shared_params.condition import Condition\n',
    );
  });

  it.skipIf(!existsSync(pinnedTypesDirectory))(
    'knock-python-bed392ec: the twin index and imports equal the pin lines (NP types/shared_params/__init__.py:3, user_set_preferences_params.py:9, recipients/preference_set_channel_setting_param.py:8@bed392ec)',
    () => {
      expect(requireContent(files, 'types/shared_params/__init__.py')).toContain(
        `${readPinnedLines('shared_params/__init__.py', 3, 3).join('')}\n`,
      );
      expect(requireContent(files, 'types/rule_create_params.py')).toContain(
        `${readPinnedLines('user_set_preferences_params.py', 9, 9).join('')}\n`,
      );
      expect(requireContent(files, 'types/rules/version_create_params.py')).toContain(
        `${readPinnedLines('recipients/preference_set_channel_setting_param.py', 8, 8).join('')}\n`,
      );
    },
  );

  it('refuses at inspect a resource whose methods import a $shared model and its twin together, which writing its module would throw on (task 1327 follow-up)', async () => {
    const resources = model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map((method) => {
        const condition = method.parameters.find(({ wireName }) => wireName === 'condition');
        return condition === undefined ? method : { ...method, responseType: condition.type };
      }),
    }));
    const clashing = { ...model, resources };
    const { pythonWriter } = createTestPythonModule();

    expect(pythonWriter.inspect(clashing).shapes.map(({ description }) => description)).toEqual([
      'resource rules: the name Condition imported from two modules, which no pinned SDK shows',
    ]);
    await expect(
      pythonWriter.write(clashing, {
        generatorVersion: '0.0.0-test',
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    ).rejects.toThrow(UnwritableSdkModelException);
  });

  it('refuses a module that imports a $shared model and its twin together, which no pinned SDK shows', () => {
    const typesModuleService = new TypesModuleService();

    expect(() =>
      typesModuleService.renderImports(
        [
          { module: 'types.shared.condition', name: 'Condition', isPackageModule: true },
          { module: 'types.shared_params.condition', name: 'Condition', isPackageModule: true },
        ],
        ['resources'],
      ),
    ).toThrow(UnwritableSdkModelException);
  });
});
