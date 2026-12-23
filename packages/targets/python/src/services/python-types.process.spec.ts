import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { IModelDefinition, ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildConformanceFixtureModel } from '../../test/fixture-model.js';
import {
  execFileText,
  installPython,
  installTimeoutMs,
  repositoryRoot,
} from '../../test/python-process.js';
import {
  buildAliasModels,
  createTestTypesServices,
  formatTypeModule,
  withPythonPackage,
} from './python-fixture.spec-support.js';
import { ClientEnvironmentService } from './client-environment.service.js';
import { PackageFileService } from './package-file.service.js';
import { RuntimeFilesService } from './runtime-files.service.js';
import { RuntimeTemplateService } from './runtime-template.service.js';
import { StreamingHandlerRenderService } from './streaming-handler-render.service.js';

const { modelFileService, paramsFileService, pythonLayoutService, typesIndexService } =
  createTestTypesServices();

/**
 * Writes files under a directory.
 *
 * @param directory - the directory.
 * @param files - the files, by their paths from `directory`.
 */
function writeFiles(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

/**
 * Writes one fixture's `types/` package beside the real runtime (task 405's `_utils` and `_types`
 * among it), formatted as the writer formats it.
 *
 * @param fixtureModel - the fixture's SDK model, with its package name set.
 * @param extraModels - models written beside the fixture's own, such as an aliased variant.
 * @returns the files, from the SDK root.
 */
async function writeTypesPackage(
  fixtureModel: ISdkModel,
  extraModels: readonly IModelDefinition[],
): Promise<IOutputFile[]> {
  const model = { ...fixtureModel, models: [...fixtureModel.models, ...extraModels] };
  const packageName = pythonLayoutService.requirePackageName(model);
  const resources = pythonLayoutService.listWrittenResources(model).map((location) => ({
    ...location,
    resource: {
      ...location.resource,
      methods: location.resource.methods.filter(({ name }) => name !== 'issue'),
    },
  }));
  const modules = [
    ...modelFileService.buildModelModules(model),
    ...paramsFileService.buildParamsModules(resources, {
      modelsByName: modelFileService.mapModelsByName(model),
      casing: model.casing,
      sortsRequestFields: true,
    }),
  ];
  const typeFiles = await Promise.all(
    modules.map(async (module) => ({
      path: pythonLayoutService.toModuleFilePath(model, module.modulePath),
      content: await formatTypeModule(module),
    })),
  );
  const runtimeFilesService = new RuntimeFilesService();
  const runtimeFiles = await runtimeFilesService.readRuntimeFiles(
    packageName,
    model.client.environmentVariablePrefix,
  );
  // `_types.py`, `_models.py` and `_base_client.py` are slotted templates (M7 parity round 3).
  const { slotted } = await runtimeFilesService.readTemplateFiles(
    packageName,
    model.client.className,
  );
  const templateFiles = new RuntimeTemplateService(new StreamingHandlerRenderService())
    .fillTemplates(slotted, model.streamingHandlers, false, false)
    .filter(({ path }) => /\/_(types|models)\.py$/.test(path));
  // `_models.py` imports `_constants.py`, which the writer generates (the raw-response header name).
  const constantsFiles = new PackageFileService(pythonLayoutService, new ClientEnvironmentService())
    .buildPackageFiles(model)
    .filter(({ path }) => path.endsWith('/_constants.py'));
  return [
    ...runtimeFiles,
    ...templateFiles,
    ...constantsFiles,
    { path: `src/${packageName}/__init__.py`, content: '' },
    ...typeFiles,
    ...typesIndexService.buildIndexFiles(model, modules),
  ];
}

/**
 * What the check imports and runs: every fixture's `types` package, a model read by its wire
 * names (an aliased field among them), and a params `TypedDict` built.
 */
const checkScript = [
  'import sys',
  'sys.path.insert(0, "src")',
  'import serialisation.types, pagination.types, streaming.types',
  'from serialisation.types import Item, AliasedItem, ItemListParams, ItemTraceParams',
  'from serialisation.types import Drawing, Shape, Status',
  'from streaming.types import MessageCreateParams',
  'validate = getattr(Item, "model_validate", None) or Item.parse_obj',
  'item = validate({"id": "i", "name": "n", "status": "active"})',
  'assert (item.id, item.status) == ("i", "active"), item',
  'aliased = (getattr(AliasedItem, "model_validate", None) or AliasedItem.parse_obj)({"itemId": "a"})',
  'assert aliased.item_id == "a", aliased',
  'assert ItemListParams(ids=["a"], cursor=None) == {"ids": ["a"], "cursor": None}',
  'assert ItemTraceParams(x_trace_id="t") == {"x_trace_id": "t"}',
  'assert len(MessageCreateParams.__args__) == 2',
  'drawing = (getattr(Drawing, "model_validate", None) or Drawing.parse_obj)({"shape": {"kind": "square"}, "status": "open"})',
  'assert type(drawing.shape).__name__ == "Square" and drawing.status == "open", drawing',
  'assert Status.__args__ == ("open", "closed") and not hasattr(serialisation.types, "StatusParam")',
  'print("types ok")',
].join('\n');

describe('the written types/ modules, imported offline under both Pydantic majors (M5a task 409)', () => {
  let root: string;
  let pythons: Map<1 | 2, string>;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    const [serialisation, pagination, streaming] = await Promise.all([
      buildConformanceFixtureModel('serialisation'),
      buildConformanceFixtureModel('pagination'),
      buildConformanceFixtureModel('streaming'),
    ]);
    const [item] = serialisation.models;
    const [id] = item?.properties ?? [];
    if (item === undefined || id === undefined) {
      throw new Error('serialisation declares Item with an id');
    }
    const aliasedItem = {
      ...item,
      name: 'AliasedItem',
      properties: [{ ...id, wireName: 'itemId' }],
    };
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-types-'));
    writeFiles(join(root, 'sdk'), [
      ...(await writeTypesPackage(withPythonPackage(serialisation, 'serialisation'), [
        aliasedItem,
        ...buildAliasModels(item),
      ])),
      ...(await writeTypesPackage(withPythonPackage(pagination, 'pagination'), [])),
      ...(await writeTypesPackage(withPythonPackage(streaming, 'streaming'), [])),
    ]);
    pythons = new Map([
      [2, await installPython(root, 2)],
      [1, await installPython(root, 1)],
    ]);
  }, installTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([2, 1] as const)(
    'imports every module, reads an aliased field, a TypeAlias and a discriminated union under Pydantic v%i',
    async (pydanticMajor) => {
      const { stdout: output } = await execFileText(
        pythons.get(pydanticMajor) ?? '',
        ['-I', '-c', checkScript],
        { cwd: join(root, 'sdk') },
      );

      expect(output).toContain('types ok');
    },
  );
});
