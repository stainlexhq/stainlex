import {
  defaultInitialisms,
  type ICasingModel,
  type IMethodModel,
  type IMethodStreamingModel,
  type IModelDefinition,
  type IParameterModel,
  type ISdkModel,
  type IWebhookUnwrapMethodModel,
  type ModelNamingService,
} from '@stainlex/sdk-model';
import {
  ArtefactKind,
  type IApiMdMethodOwner,
  type IArtefactSupport,
  type ILanguageProfile,
  type ISdkJsonDeclarationWriter,
  type IRenderedArgument,
  type ISnippetParts,
  type IWrittenResource,
  type ReadmeSectionKind,
  requirePackageName,
  snippetNames,
  snippetPropertyPattern,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import type { IPythonLanguageProfileParts } from '../interfaces/i-python-language-profile-parts.js';
import { isWritablePythonName } from '../constants/python-identifier.constant.js';
import { reservedTypeNames } from '../constants/python-keywords.constant.js';
import { takenTopLevelModuleNames } from '../constants/python-top-level-modules.constant.js';
import { renderPythonContributingGuide } from '../constants/python-contributing.constant.js';
import { pythonReadmeSectionPlan } from '../constants/python-readme-section-plan.constant.js';
import { pythonPhase3Owner, pythonTarget } from '../constants/python-target.constant.js';
import { takenClientMemberNames } from '../constants/conformance-option-names.constant.js';
import { errorClassNamesByStatus } from '../constants/status-error-classes.constant.js';
import type { PythonLayoutService } from './python-layout.service.js';
import type { PythonNamingService } from './python-naming.service.js';

/**
 * The Python skeleton's language profile: every answer is the one the Python writer gives, so a
 * README or `api.md` line never names a member the skeleton lacks.
 *
 * @remarks
 * - Names are written as the config or wire spells them (snake_case), because the skeleton converts
 *   none; type names are PascalCase, through the model naming service.
 * - What the skeleton never writes (streaming, webhooks, WebSockets, pagination, models outside a
 *   resource) answers "none"; naming one of them is unreachable and throws the writer's own guard.
 * - Paths are relative to the package, because the profile does not know the package's name:
 *   `clientMethodsFilePath` is `_client.py` and a models-only file `types/<name>.py`. The port names
 *   paths from the SDK's root (task 316); giving it the model is an M5 port change.
 * - The ON-7 rendering members render a Python example: keyword arguments, `os.environ`, `for` and
 *   `async for`. The `api.md` members delegate to `PythonApiMdLineService`.
 */
export class PythonLanguageProfile implements ILanguageProfile {
  readonly target = pythonTarget;

  readonly clientMethodsFilePath = '_client.py';

  /**
   * The language-neutral artefacts, `LICENSE` and `.stats.yml`, and the breaking-change workflow,
   * whose service writes Python's own check (F41). The README and `api.md` are written in Python's own
   * form (task 422). The organisation files (`CONTRIBUTING.md`, `SECURITY.md`, `CODEOWNERS`) are written
   * by the config-driven service, with Python's own guide (task 1349). `scripts/mock-spec.json` is written
   * too, because `pytest` runs against it in `build` (M18 task 1350); the pinned SDKs hold no such file
   * (UNCONFIRMED: it is stainlex's own check input, as for TypeScript and Go). The migration guide is not:
   * the pinned cache of A, I and O (`@40155da`, `@12b6674`, `@b90fe1f`) holds no `MIGRATION.md` to write it
   * from, so phase 3 owns it (task 433). Each one skipped raises a Warning (ON-25).
   */
  readonly artefactSupport: IArtefactSupport = {
    writtenArtefacts: [
      ArtefactKind.organisationFiles,
      ArtefactKind.readme,
      ArtefactKind.apiMd,
      ArtefactKind.license,
      ArtefactKind.stats,
      ArtefactKind.breakingChangeWorkflow,
      ArtefactKind.mockSpec,
    ],
    owner: pythonPhase3Owner,
  };

  readonly codeFenceLanguage = 'python';

  /** {@inheritDoc ILanguageProfile.apiMdTypesLabel} */
  readonly apiMdTypesLabel = 'Types:';

  /** {@inheritDoc ILanguageProfile.hasApiMdTitle} Python: none, `api.md` starts at its first group (`O api.md:1@b90fe1f`). */
  readonly hasApiMdTitle = false;

  /**
   * {@inheritDoc ILanguageProfile.listsModelOnlyGroupsInResourceOrder} Python: I lists `# ILGS`,
   * `## v1` after `# Enrichments`, as its config orders them (`I api.md:65-72@12b6674`, task 481).
   */
  readonly listsModelOnlyGroupsInResourceOrder = true;

  /**
   * {@inheritDoc ILanguageProfile.apiMdSharedGroupHeading} Python: O titles
   * it `# Shared Types` and list its types in one fenced import, with no label
   * (`O api.md:1-5@b90fe1f`, follow-up 481-S).
   */
  readonly apiMdSharedGroupHeading = 'Shared Types';

  /** {@inheritDoc ILanguageProfile.nullLiteral} */
  readonly nullLiteral = 'None';

  /** {@inheritDoc ILanguageProfile.errorClassNames} */
  readonly errorClassNames = errorClassNamesByStatus;

  /** {@inheritDoc ILanguageProfile.snippetLanguage} */
  readonly snippetLanguage = pythonTarget;

  /** {@inheritDoc ILanguageProfile.hasOwnSnippetCall} Python: the shared README call. */
  readonly hasOwnSnippetCall = false;

  /**
   * The README's sections, in the order of O's headings (`O README.md@b90fe1f`; topic 14 of
   * `python-output-observed-v1-2.md`). The conditional ones sit where I, L and H place
   * them: pagination, nested params and file uploads after the types (`I README.md:139@12b6674`,
   * `L README.md:126,189@a345491`, `H README.md:118,189@9be4f05`). Streaming is left out, because the profile lists no streaming method.
   * Contributing ends the README, linking the `CONTRIBUTING.md` the target writes (task 1349).
   */
  readonly readmeSectionPlan: readonly ReadmeSectionKind[] = pythonReadmeSectionPlan;

  /**
   * @param modelNamingService - cases title words.
   * @param pythonNamingService - names members and types.
   * @param pythonLayoutService - lists what the writer writes.
   * @param parts - the `api.md` line and naming override services, the writer's own.
   */
  constructor(
    private readonly modelNamingService: ModelNamingService,
    private readonly pythonNamingService: PythonNamingService,
    private readonly pythonLayoutService: PythonLayoutService,
    private readonly parts: IPythonLanguageProfileParts,
  ) {}

  /** {@inheritDoc ILanguageProfile.declarationWriter} */
  get declarationWriter(): ISdkJsonDeclarationWriter {
    return this.parts.declarationWriter;
  }

  /** {@inheritDoc ILanguageProfile.renderContributingGuide} */
  renderContributingGuide(model: ISdkModel): string {
    return renderPythonContributingGuide(
      model.client.className,
      this.pythonLayoutService.requirePackageName(model),
      model.pythonTarget?.useUv === true,
    );
  }

  /** A resource property or method: its snake_case name, a keyword escaped. */
  toMemberName(name: string): string {
    return this.pythonNamingService.toMemberName(name);
  }

  /** A positional argument: the parameter's snake_case name. */
  toArgumentName(name: string): string {
    return this.pythonNamingService.toMemberName(name);
  }

  /** A client option: its snake_case name. */
  toClientOptionName(name: string): string {
    return this.pythonNamingService.toMemberName(name);
  }

  /**
   * {@inheritDoc ILanguageProfile.isClientOptionNameFree}
   *
   * @remarks
   * Python: the option is written as it is named, so the name must be a writable identifier and not
   * one the skeleton's client already has: a constructor argument it takes (`base_url`, `timeout`,
   * `max_retries`, `default_headers`, `default_query`, `http_client`) or a member of the client and
   * its base (`auth_headers`, `get`, `request`). The skeleton writes no scheme helper, so the scheme
   * names take nothing.
   */
  isClientOptionNameFree(optionName: string): boolean {
    return isWritablePythonName(optionName) && !takenClientMemberNames.includes(optionName);
  }

  /** {@inheritDoc ILanguageProfile.isClientNameWritable} */
  isClientNameWritable(organizationName: string): boolean {
    const className = this.toTypeName(organizationName, {
      initialisms: defaultInitialisms,
      overrides: [],
    });
    return /^[A-Z]/i.test(className) && !reservedTypeNames.includes(className);
  }

  /** {@inheritDoc ILanguageProfile.isPackageNameWritable} */
  isPackageNameWritable(packageName: string): boolean {
    return isWritablePythonName(packageName) && !takenTopLevelModuleNames.includes(packageName);
  }

  /** A dict key: always a string literal. */
  toPropertyKey(name: string): string {
    return this.toScalarLiteral(name);
  }

  /** A type or class: PascalCase. */
  toTypeName(name: string, casing: ICasingModel): string {
    return this.pythonNamingService.toTypeName(name, casing);
  }

  /** Capitalised words, e.g. `Api Key`. */
  toTitleWords(name: string, casing: ICasingModel): string {
    return this.modelNamingService.toCapitalWords(name, casing);
  }

  /** Unreachable: the skeleton writes no paginated method. */
  toPageAliasName(itemModelName: string): string {
    return this.pythonNamingService.toPageAliasName(itemModelName);
  }

  /** Unreachable until task 422 lists webhook methods: it names the event type, which task 416 writes as the union. */
  toWebhookEventTypeName(resourceClassName: string, method: IWebhookUnwrapMethodModel): string {
    throw new UnwritableSdkModelException(
      pythonTarget,
      `method ${resourceClassName}.${method.name}`,
      'webhook-unwrap methods',
    );
  }

  /** A Python literal: a double-quoted string, `True`/`False`, or the number. */
  toScalarLiteral(value: string | number | boolean): string {
    if (typeof value === 'boolean') {
      return value ? 'True' : 'False';
    }
    return typeof value === 'string' ? JSON.stringify(value) : String(value);
  }

  /** The skeleton writes no streaming method. */
  findWrittenStreaming(): IMethodStreamingModel | null {
    return null;
  }

  /** {@inheritDoc PythonLayoutService.listWrittenResources} */
  listWrittenResources(model: ISdkModel): IWrittenResource[] {
    return this.pythonLayoutService.listWrittenResources(model);
  }

  /** {@inheritDoc PythonLayoutService.listWrittenMethods} */
  listWrittenMethods(methods: readonly IMethodModel[]): IMethodModel[] {
    return this.pythonLayoutService.listWrittenMethods(methods);
  }

  /** {@inheritDoc PythonLayoutService.listWrittenParameters} */
  listCallParameters(method: IMethodModel): IParameterModel[] {
    return this.pythonLayoutService.listWrittenParameters(method);
  }

  /**
   * Not yet listed: the writer writes a webhooks resource (task 416), but the README and `api.md`
   * listing of its methods goes through this profile and is a later task's (L's README has a
   * `## Webhooks` section, `L README.md:212@a345491`).
   */
  listWrittenWebhookMethods(): IWebhookUnwrapMethodModel[] {
    return [];
  }

  /**
   * The `python` `type_name` renames and Python's respelling of type names (481-T), as the writer
   * applies them (`PythonNamingOverrideService.applyNamingOverrides`).
   */
  applyNamingOverrides(model: ISdkModel): ISdkModel {
    return this.parts.pythonNamingOverrideService.applyNamingOverrides(model);
  }

  /**
   * The written models one resource declares, by name, as `api.md` lists them: I lists `Document`
   * third, where its config declares `document` last (`I api.md:73-86@12b6674`; O's two `$shared`
   * models, `O api.md:4@b90fe1f`, agree). The order of names alike but for case is UNCONFIRMED.
   */
  listWrittenModels(resourcePath: readonly string[], model: ISdkModel): IModelDefinition[] {
    return this.pythonLayoutService
      .listWrittenModels(model)
      .filter((definition) => definition.resourcePath.join('.') === resourcePath.join('.'))
      .sort((first, second) => (first.name < second.name ? -1 : Number(first.name > second.name)));
  }

  /** {@inheritDoc PythonApiMdLineService.listModelOnlyResourcePaths} */
  listModelOnlyResourcePaths(model: ISdkModel): Array<readonly string[]> {
    return this.parts.pythonApiMdLineService.listModelOnlyResourcePaths(model);
  }

  /** {@inheritDoc PythonApiMdLineService.toModelOnlyFilePath} */
  toModelOnlyFilePath(resourcePath: readonly string[]): string {
    return this.parts.pythonApiMdLineService.toModelOnlyFilePath(resourcePath);
  }

  /** The skeleton writes only JSON responses. */
  isStreamedResponseKind(): boolean {
    return false;
  }

  /** The skeleton writes only model responses. */
  findResponseBodyTypeName(): string | null {
    return null;
  }

  /** `client = Acme(\n    api_key=...,\n)`. */
  renderClientConstruction(
    variableName: string,
    clientClassName: string,
    optionArguments: readonly IRenderedArgument[],
  ): string {
    if (optionArguments.length === 0) {
      return `${variableName} = ${clientClassName}()`;
    }
    const lines = optionArguments.map(
      ({ name, valueSource, comment }) =>
        `    ${name}=${valueSource},${comment === null ? '' : `  # ${comment}`}`,
    );
    return `${variableName} = ${clientClassName}(\n${lines.join('\n')}\n)`;
  }

  /** `os.environ.get("NAME")`. */
  renderEnvironmentRead(variable: string): string {
    return `os.environ.get(${JSON.stringify(variable)})`;
  }

  /** Keyword arguments, `name="x", count=2`. */
  renderParamsObject(params: readonly IRenderedArgument[]): string {
    return params.map(({ name, valueSource }) => `${name}=${valueSource}`).join(', ');
  }

  /** `for item in client.cards.list():`. */
  renderIteration(itemName: string, iterableSource: string): string {
    return `for ${itemName} in ${iterableSource}:`;
  }

  /** `async for item in client.cards.list():`, the loop the async client's streams and pages take. */
  renderAsyncIteration(itemName: string, iterableSource: string): string {
    return `async for ${itemName} in ${iterableSource}:`;
  }

  /** `[a, b]`. */
  renderArrayLiteral(itemSources: readonly string[]): string {
    return `[${itemSources.join(', ')}]`;
  }

  /** A dict, `{"id": "c1"}`; `{}` for none. */
  renderObjectLiteral(fields: readonly IRenderedArgument[]): string {
    const entries = fields.map(
      ({ name, valueSource }) => `${this.toPropertyKey(name)}: ${valueSource}`,
    );
    return `{${entries.join(', ')}}`;
  }

  /** {@inheritDoc PythonApiMdLineService.renderTypes} */
  renderApiMdTypes(filePath: string, typeNames: readonly string[], model: ISdkModel): string[] {
    return this.parts.pythonApiMdLineService.renderTypes(filePath, typeNames, model);
  }

  /** {@inheritDoc PythonApiMdLineService.renderMethodLine} */
  renderApiMdMethodLine(method: IMethodModel, owner: IApiMdMethodOwner, model: ISdkModel): string {
    return this.parts.pythonApiMdLineService.renderMethodLine(method, owner, model);
  }

  /**
   * {@inheritDoc ILanguageProfile.renderSnippet}
   *
   * @remarks
   * Python: the README's usage form (`O README.md:23-43@b90fe1f`, E-10): `import os` when the client
   * reads the environment, the import, the client, then the call with its result printed, or its
   * items looped over when it returns a page. The skeleton writes no stream, so no snippet loops over
   * one.
   * @throws UnwritableSdkModelException, as an internal guard, when the shared call is missing.
   */
  renderSnippet({ model, call, clientConstruction, isPaginated }: ISnippetParts): string {
    if (call === null || clientConstruction === null) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        `the snippet of ${model.client.className}`,
        'a snippet without the shared call, which hasOwnSnippetCall: false always gives',
      );
    }
    const args = call.args.filter((argument) => argument !== '');
    const callSource = `${call.callee}(${args.join(', ')})`;
    const { result, item } = snippetNames;
    const property = call.method.docsResponseProperty;
    const printed =
      typeof property === 'string' && snippetPropertyPattern.test(property)
        ? `${result}.${property}`
        : result;
    const useLines = isPaginated
      ? [this.renderIteration(item, callSource), `    print(${item})`]
      : [`${result} = ${callSource}`, `print(${printed})`];
    return [
      ...(clientConstruction.includes('os.environ') ? ['import os'] : []),
      `from ${requirePackageName(model, this.target)} import ${model.client.className}`,
      '',
      clientConstruction,
      '',
      ...useLines,
    ].join('\n');
  }
}
