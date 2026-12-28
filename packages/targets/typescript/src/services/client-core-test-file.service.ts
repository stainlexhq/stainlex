import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  findRootPackageName,
  type IClientModel,
  type IClientOptionModel,
  type ISdkModel,
  PrimitiveKind,
} from '@stainlex/sdk-model';
import { type IOutputFile, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { clientCoreTestTemplates } from '../constants/client-core-test-templates.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { ClientCoreTestSlot } from '../enums/client-core-test-slot.enum.js';
import type { IClientBaseSlotFill } from '../interfaces/i-client-base-slot-fill.js';
import type { ClientBaseTemplateService } from './client-base-template.service.js';
import type { RuntimeFilesService } from './runtime-files.service.js';
import type { TestValueService } from './test-value.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** `runtime/tests/`, resolved the same way from `src/services/` and from `dist/services/`. */
const testTemplateDirectory = fileURLToPath(new URL('../../runtime/tests/', import.meta.url));

/** The directory the templates ship into: the SDK's own `tests/`, beside `tests/api-resources/`. */
const sdkTestDirectory = 'tests/';

/** The start of a server variable in an environment's URL, which a test without the option cannot fill. */
const serverVariableMarker = '{';

/**
 * Builds the SDK's client-core unit tests (`tests/index.test.ts`, `tests/buildHeaders.test.ts`) from
 * the templates in `runtime/tests/`, filled with what only the SDK model knows: the client class and
 * package, the placeholder options, the environment variables and the environments (Gate TS-8).
 *
 * @remarks
 * The templates are runtime files: they type-check in the runtime tree against a stand-in client, and
 * ship into the SDK with their slots filled through `ClientBaseTemplateService.fillTemplate`, which
 * renames the placeholders first, as it does for every runtime file. Every request they make goes to an
 * injected `fetch`, so they need neither the mock server nor `TEST_API_BASE_URL`. Unconfirmed name.
 */
export class ClientCoreTestFileService {
  /**
   * @param clientBaseTemplateService - fills a template's slots from its own slot set.
   * @param runtimeFilesService - renames the templates' placeholders for the SDK.
   * @param testValueService - writes the placeholder value of a required option, as the endpoint tests do.
   * @param typeScriptNamingService - cases the option names the client binds.
   */
  constructor(
    private readonly clientBaseTemplateService: ClientBaseTemplateService,
    private readonly runtimeFilesService: RuntimeFilesService,
    private readonly testValueService: TestValueService,
    private readonly typeScriptNamingService: TypeScriptNamingService,
  ) {}

  /**
   * Builds every client-core test file of one SDK.
   *
   * @param model - the SDK model, as the writer writes it.
   * @returns the files at `tests/<template path>`, in template order, unformatted and without the
   *   generated-file header.
   * @throws UnwritableSdkModelException when the SDK model names no TypeScript package, which the
   *   unwritable-shape finder lists first.
   * @throws {ClientBaseSlotException} when a template's markers and its slot set differ.
   */
  async buildTestFiles(model: ISdkModel): Promise<IOutputFile[]> {
    const fills = this.listSlotFills(model);
    return Promise.all(
      clientCoreTestTemplates
        .filter(({ isWrittenFor }) => isWrittenFor === undefined || isWrittenFor(model))
        .map(async ({ path, sourcePath, slots }) => {
          const template = await readFile(join(testTemplateDirectory, sourcePath ?? path), 'utf8');
          return {
            path: `${sdkTestDirectory}${path}`,
            content: this.clientBaseTemplateService.fillTemplate(
              this.runtimeFilesService.renamePlaceholders(
                template,
                model.client.className,
                model.client.isTreeShakable,
              ),
              slots,
              fills.filter(({ slot }) => slots.includes(slot)),
            ),
          };
        }),
    );
  }

  /**
   * Lists the code of each slot.
   *
   * @param model - the SDK model.
   * @returns one fill per `ClientCoreTestSlot`.
   */
  private listSlotFills(model: ISdkModel): ReadonlyArray<IClientBaseSlotFill<ClientCoreTestSlot>> {
    const { client } = model;
    const packageName = findRootPackageName(model, typescriptTarget);
    if (packageName === undefined) {
      throw new UnwritableSdkModelException(
        typescriptTarget,
        sdkTestDirectory,
        'no package name to import',
      );
    }
    const testClientOptions = client.options.filter(({ isSetInTestClient }) => isSetInTestClient);
    return [
      {
        slot: ClientCoreTestSlot.testClientImport,
        code: `import ${client.className} from '${packageName}';`,
      },
      {
        slot: ClientCoreTestSlot.testClientOptions,
        code: testClientOptions
          .map(
            (option) =>
              `${this.typeScriptNamingService.toOptionName(option, model.casing)}: ${this.testValueService.renderOptionValue(option, model)},`,
          )
          .join('\n'),
      },
      {
        slot: ClientCoreTestSlot.testEnvironmentVariables,
        code: this.renderEnvironmentVariables(model),
      },
      {
        slot: ClientCoreTestSlot.testIdempotencyHeader,
        code: `const idempotencyHeader = ${JSON.stringify(client.idempotencyHeader)};`,
      },
    ];
  }

  /**
   * Writes the `testEnvironmentVariables` block: the base URL variable, whether a base URL is
   * required, the environment cases and the option cases.
   *
   * @param model - the SDK model: the client's prefix, environments and options.
   * @returns the block's lines.
   */
  private renderEnvironmentVariables(model: ISdkModel): string {
    const { client } = model;
    return [
      `const baseUrlCase: IBaseUrlCase = { variableName: ${JSON.stringify(`${client.environmentVariablePrefix}_BASE_URL`)}, isRequired: ${String(client.environments.length === 0)} };`,
      this.renderCases('environmentCases', 'IEnvironmentCase', this.listEnvironmentCases(client)),
      this.renderCases('optionCases', 'IOptionCase', this.listOptionCases(model)),
      `const logVariableName = ${JSON.stringify(`${client.environmentVariablePrefix}_LOG`)};`,
    ].join('\n');
  }

  /**
   * Lists the `IEnvironmentCase` objects of the environments whose URL needs no server variable. One
   * environment has no `environment` option to select it (H-M7 10), so its case gives no options.
   *
   * @param client - the client model, whose first environment is its default.
   * @returns each case as an object literal.
   */
  private listEnvironmentCases(client: IClientModel): string[] {
    return client.environments.flatMap(({ name, baseUrl }, index) =>
      baseUrl.includes(serverVariableMarker)
        ? []
        : [
            `{ options: ${client.environments.length === 1 ? '{}' : `{ environment: ${JSON.stringify(name)} }`}, baseURL: ${JSON.stringify(baseUrl)}, isDefault: ${String(index === 0)} }`,
          ],
    );
  }

  /**
   * Lists the `IOptionCase` objects of the string options that read an environment variable or must
   * be given a value: the options whose absence the tests exercise.
   *
   * @param model - the SDK model.
   * @returns each case as an object literal.
   */
  private listOptionCases(model: ISdkModel): string[] {
    return model.client.options
      .filter(
        (option) =>
          option.type === PrimitiveKind.string &&
          (option.environmentVariable !== null || this.isRequiredWithoutDefault(option)),
      )
      .map((option) => {
        const name = this.typeScriptNamingService.toOptionName(option, model.casing);
        return `{
          optionName: ${JSON.stringify(name)},
          variableName: ${option.environmentVariable === null ? 'null' : JSON.stringify(option.environmentVariable)},
          isRequired: ${String(this.isRequiredWithoutDefault(option))},
          buildOptions: (value) => ({ ${name}: value }),
          readOption: (client) => client.${name},
        }`;
      });
  }

  /**
   * Whether construction fails when the option is not given: it is required and has no default, so no
   * value resolves from its argument or its variable.
   *
   * @param option - the client option.
   */
  private isRequiredWithoutDefault(option: IClientOptionModel): boolean {
    return option.isRequired && option.defaultValue === null;
  }

  /**
   * Writes one list of cases as a typed constant.
   *
   * @param name - the constant's name.
   * @param interfaceName - the interface its entries have, declared in the template.
   * @param cases - the entries.
   * @returns the declaration; `[]` when there are none.
   */
  private renderCases(name: string, interfaceName: string, cases: readonly string[]): string {
    return `const ${name}: ${interfaceName}[] = [${cases.map((entry) => `${entry},`).join('\n')}];`;
  }
}
