import type { IModelDefinition, ISdkModel } from '@stainlex/sdk-model';
import type { IOutputFile, ITargetWarning } from '@stainlex/writer-kit';

import { sortsSchemaProperties } from '../constants/schema-property-order.constant.js';
import type { IMethodTestContext } from '../interfaces/i-method-test-context.js';
import type { IPythonCodeBlock } from '../interfaces/i-python-code-block.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import type { ISdkTestFiles } from '../interfaces/i-sdk-test-files.js';
import type { ITestFileParts } from '../interfaces/i-test-file-parts.js';
import { PythonTestValueTypeReader } from './python.test-value-type-reader.js';

/** The templates' slot for the test client's option values, one module constant each. */
const optionConstantsSlot = /__TEST_OPTION_CONSTANTS__/g;

/** The templates' slot for the test client's option arguments, each followed by `, `. */
const optionArgumentsSlot = /__TEST_OPTION_ARGUMENTS__/g;

/** The test suite's templates that carry the banner (`I tests/conftest.py:1@12b6674`). */
const banneredTemplatePaths: ReadonlySet<string> = new Set(['tests/conftest.py']);

/** The folder of the resource tests. */
const resourceTestsDirectory = 'tests/api_resources';

/**
 * Writes the SDK's own test suite (F35, M5a task 421; topic 12 of `python-output-observed-v1-2.md`):
 * - `tests/api_resources/<path>/test_<resource>.py`, bannered, one per resource with a tested method:
 *   a `Test<Resource>` class parametrised over loose and strict clients and a `TestAsync<Resource>`
 *   class that adds an `aiohttp` id (`O tests/api_resources/test_agency.py:17-18,59-62@b90fe1f`), each
 *   holding `PythonMethodTestService`'s tests; nested resources are folders
 *   (`I tests/api_resources/classifications/test_universal.py@12b6674`), each with a bannered
 *   `__init__.py` (`I tests/api_resources/__init__.py:1@12b6674`);
 * - the templates `tests/conftest.py`, `tests/utils.py` and `tests/test_client.py`, whose option slots
 *   are filled here: each option the test client sets (`isSetInTestClient`: required,
 *   `required_in_tests` or a test credential) is a module constant `My <Capital Words>`
 *   (`I tests/conftest.py:48@12b6674`, `api_key = "My API Key"`), passed by name.
 *
 * The result variable is the resource's last name made singular (`agency`, `embedding`,
 * `O ...test_agency.py:22@b90fe1f`, `I tests/api_resources/test_embeddings.py:23@12b6674`).
 */
export class PythonTestFileService {
  /**
   * @param parts - the layout, the models, the method test writer and the model naming service.
   */
  constructor(private readonly parts: ITestFileParts) {}

  /**
   * Writes the test suite.
   *
   * @param model - the SDK model, inside the writer's scope.
   * @param templates - the suite's templates, names filled (`RuntimeFilesService.readTestFiles`).
   * @returns the files, unformatted and without their header, split by banner.
   */
  buildTestFiles(model: ISdkModel, templates: readonly IOutputFile[]): ISdkTestFiles {
    const filled = templates.map((file) => ({
      path: file.path,
      content: this.fillOptionSlots(model, file.content),
    }));
    const modelsByName = this.parts.modelFileService.mapModelsByName(model);
    const resourceFiles = this.parts.pythonLayoutService
      .listWrittenResources(model)
      .map((location) => this.buildResourceTestFile(model, location, modelsByName))
      .filter((file) => file !== null);
    const directories = this.listTestDirectories(resourceFiles);
    return {
      bannered: [
        ...directories.map((directory) => ({ path: `${directory}/__init__.py`, content: '' })),
        ...filled.filter(({ path }) => banneredTemplatePaths.has(path)),
        ...resourceFiles,
      ],
      bannerless: filled.filter(({ path }) => !banneredTemplatePaths.has(path)),
    };
  }

  /**
   * Reports what of each written method's tests is left out (`PythonMethodTestService.listOmissionWarnings`)
   * as the Warning `Test/ValueOmitted`, so an untested endpoint or value is never silent (F35, D4).
   *
   * @param model - the SDK model, inside the writer's scope.
   * @returns the warnings, method by method.
   */
  listOmissionWarnings(model: ISdkModel): ITargetWarning[] {
    const modelsByName = this.parts.modelFileService.mapModelsByName(model);
    return this.parts.pythonLayoutService.listWrittenResources(model).flatMap((location) => {
      const context = this.toMethodTestContext(model, location, modelsByName);
      return this.parts.pythonLayoutService
        .listWrittenMethods(location.resource.methods)
        .flatMap((method) =>
          this.parts.pythonMethodTestService.listOmissionWarnings(method, context),
        );
    });
  }

  /** What writing a resource's method tests depends on. */
  private toMethodTestContext(
    model: ISdkModel,
    location: IPythonResourceLocation,
    modelsByName: ReadonlyMap<string, IModelDefinition>,
  ): IMethodTestContext {
    return {
      location,
      clientClassName: model.client.className,
      resultName: this.parts.modelNamingService.singularise(
        location.propertyPath.at(-1) ?? '',
        model.casing,
      ),
      model,
      typeReader: new PythonTestValueTypeReader(modelsByName),
      isMockTestDisabled: model.testSettings.isMockTestDisabled,
      methodContext: {
        modelsByName,
        arrayFormat: model.multipartSettings.arrayFormat,
        isPerEndpointSecurity: model.client.isPerEndpointSecurity,
        hasIdempotencyHeader: model.client.idempotencyHeader !== null,
        casing: model.casing,
        resourceHeaders: location.resource.defaultHeaders,
        typesDirectory: location.typesDirectory,
        streamingHandlers: model.streamingHandlers,
        sortsRequestFields: sortsSchemaProperties(model),
      },
    };
  }

  /** Fills the option slots: one constant line per option, and the arguments that pass them. */
  private fillOptionSlots(model: ISdkModel, content: string): string {
    const options = model.client.options.filter(({ isSetInTestClient }) => isSetInTestClient);
    const constants = options.map(
      ({ name }) =>
        `${name} = "My ${this.parts.modelNamingService.toCapitalWords(name, model.casing)}"`,
    );
    const argumentsText = options.map(({ name }) => `${name}=${name}, `).join('');
    return content
      .replace(optionConstantsSlot, constants.join('\n'))
      .replace(optionArgumentsSlot, argumentsText);
  }

  /** One resource's test module, or `null` when none of its methods is tested. */
  private buildResourceTestFile(
    model: ISdkModel,
    location: IPythonResourceLocation,
    modelsByName: ReadonlyMap<string, IModelDefinition>,
  ): IOutputFile | null {
    const context = this.toMethodTestContext(model, location, modelsByName);
    const methods = this.parts.pythonLayoutService.listWrittenMethods(location.resource.methods);
    const renderClass = (isAsync: boolean): IPythonCodeBlock =>
      this.joinBlocks(
        methods.map((method) =>
          this.parts.pythonMethodTestService.renderMethodTests(method, context, isAsync),
        ),
      );
    const [syncTests, asyncTests] = [renderClass(false), renderClass(true)];
    if (syncTests.lines.length === 0) {
      return null;
    }
    const packageName = this.parts.pythonLayoutService.requirePackageName(model);
    const className = this.parts.pythonNamingService.toTypeName(
      location.propertyPath.at(-1) ?? '',
      model.casing,
    );
    const lines = [
      ...this.renderPreamble(model, packageName, [...syncTests.imports, ...asyncTests.imports]),
      `class Test${className}:`,
      '    parametrize = pytest.mark.parametrize("client", [False, True], indirect=True, ids=["loose", "strict"])',
      '',
      ...syncTests.lines,
      '',
      `class TestAsync${className}:`,
      '    parametrize = pytest.mark.parametrize(',
      '        "async_client", [False, True, {"http_client": "aiohttp"}], indirect=True, ids=["loose", "strict", "aiohttp"]',
      '    )',
      '',
      ...asyncTests.lines,
    ];
    const folders = location.propertyPath.slice(0, -1);
    return {
      path: [
        resourceTestsDirectory,
        ...folders,
        `test_${location.propertyPath.at(-1) ?? ''}.py`,
      ].join('/'),
      content: `${lines.join('\n')}\n`,
    };
  }

  /** Every folder of the suite, outermost first: `tests`, then each folder holding a test module. */
  private listTestDirectories(resourceFiles: readonly IOutputFile[]): string[] {
    const directories = resourceFiles.flatMap(({ path }) => {
      const segments = path.split('/').slice(0, -1);
      return segments.slice(1).map((_, index) => segments.slice(0, index + 2).join('/'));
    });
    return ['tests', ...new Set(directories)];
  }

  /** Joins the methods' tests into a class body, leaving out the methods no test is written for. */
  private joinBlocks(blocks: ReadonlyArray<IPythonCodeBlock | null>): IPythonCodeBlock {
    const written = blocks.filter((block) => block !== null);
    return {
      lines: written.flatMap(({ lines }) => lines),
      imports: written.flatMap(({ imports }) => imports),
    };
  }

  /**
   * The module's lines before its classes, as O writes them (`O tests/api_resources/test_agency.py:3-14@b90fe1f`):
   * the library imports, the two clients, `assert_matches_type`, the result types and `base_url`.
   */
  private renderPreamble(
    model: ISdkModel,
    packageName: string,
    imports: readonly IPythonImport[],
  ): string[] {
    const { className } = model.client;
    return [
      'from __future__ import annotations',
      '',
      'import os',
      'from typing import Any, cast',
      '',
      'import pytest',
      '',
      `from ${packageName} import ${className}, Async${className}`,
      'from tests.utils import assert_matches_type',
      ...this.renderImports(packageName, imports),
      '',
      'base_url = os.environ.get("TEST_API_BASE_URL", "http://127.0.0.1:4010")',
      '',
      '',
    ];
  }

  /**
   * One line per module the result types come from. A model is imported from its `types` package,
   * which re-exports it (`from onebusaway.types import AgencyRetrieveResponse`,
   * `O tests/api_resources/test_agency.py:12@b90fe1f`); a page class from `pagination`
   * (`A tests/api_resources/test_models.py:13@40155da`).
   */
  private renderImports(packageName: string, imports: readonly IPythonImport[]): string[] {
    const namesByModule = new Map<string, string[]>();
    for (const { module, name, isPackageModule } of imports) {
      const segments = module.split('.');
      const exportingModule = segments[0] === 'types' ? segments.slice(0, -1) : segments;
      const written = isPackageModule ? [packageName, ...exportingModule].join('.') : module;
      const names = namesByModule.get(written) ?? [];
      namesByModule.set(written, names.includes(name) ? names : [...names, name]);
    }
    return [...namesByModule].map(([module, names]) => `from ${module} import ${names.join(', ')}`);
  }
}
