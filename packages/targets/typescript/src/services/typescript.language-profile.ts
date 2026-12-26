import {
  defaultInitialisms,
  type ICasingModel,
  type IMethodModel,
  type IMethodStreamingModel,
  type IModelDefinition,
  type IParameterModel,
  type IResourceModel,
  type ISdkModel,
  type IWebhookUnwrapMethodModel,
  type ResponseKind,
} from '@stainlex/sdk-model';
import {
  ArtefactKind,
  type IApiMdMethodOwner,
  type IArtefactSupport,
  type ILanguageProfile,
  type ISdkJsonDeclarationWriter,
  type IRenderedArgument,
  type ISnippetParts,
  type ReadmeSectionKind,
  requirePackageName,
  UnwritableSdkModelException,
  snippetNames,
  snippetPropertyPattern,
} from '@stainlex/writer-kit';

import {
  clientMemberNames,
  constructorOptionNames,
  tokenReplayMemberNames,
} from '../constants/client-member-names.constant.js';
import { apiErrorClassNamesByStatus } from '../constants/api-error-class-names.constant.js';
import { nodeCoreModuleNames } from '../constants/node-core-module-names.constant.js';
import { toCallArguments } from '../constants/params-argument.constant.js';
import { reservedTypeNames } from '../constants/reserved-type-names.constant.js';
import { topLevelFilePath } from '../constants/resource-file-paths.constant.js';
import { findWrittenStreaming } from '../constants/streaming-method.constant.js';
import { toBaseClassName } from '../constants/tree-shaking.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';
import { listWrittenWebhookMethods } from '../constants/webhook-method.constant.js';
import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { ITypeScriptLanguageProfileParts } from '../interfaces/i-typescript-language-profile-parts.js';
import { readmeSectionPlan } from '../constants/readme-section-plan.constant.js';
import { streamedResponseKinds } from './method-type-declaration.service.js';
import type { ResourceLayoutService } from './resource-layout.service.js';
import { typeByResponseKind } from './resource-method.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/**
 * The TypeScript target's language profile: every answer delegates to the service or rule the
 * TypeScript writer itself uses, so the README and `api.md` name and place exactly what the writer
 * writes.
 *
 * @remarks
 * Built from the writer's own service instances (`createTypescriptModule`), never second copies, so
 * the layout it reports is the one the writer wrote.
 */
export class TypeScriptLanguageProfile implements ILanguageProfile {
  readonly target = typescriptTarget;

  readonly clientMethodsFilePath = topLevelFilePath;

  /** Every artefact: each is written in TypeScript's shape (F34). */
  readonly artefactSupport: IArtefactSupport = {
    writtenArtefacts: Object.values(ArtefactKind),
    owner: 'F34',
  };

  /** {@inheritDoc ILanguageProfile.apiMdTypesLabel} */
  readonly apiMdTypesLabel = 'Types:';

  /** {@inheritDoc ILanguageProfile.hasApiMdTitle} */
  readonly hasApiMdTitle = true;

  /**
   * {@inheritDoc ILanguageProfile.listsModelOnlyGroupsInResourceOrder} TypeScript: I lists `# ILGS`,
   * `## v1` after `# Enrichments`, as its config orders them (`isaacus-typescript api.md:55-57@3c85fd30`,
   * follow-up 481-U).
   */
  readonly listsModelOnlyGroupsInResourceOrder = true;

  /** {@inheritDoc ILanguageProfile.apiMdSharedGroupHeading} TypeScript: `# Shared`, as any group. */
  readonly apiMdSharedGroupHeading = null;

  /** {@inheritDoc ILanguageProfile.nullLiteral} */
  readonly nullLiteral = 'null';

  /** {@inheritDoc ILanguageProfile.codeFenceLanguage} */
  readonly codeFenceLanguage = 'ts';

  /** {@inheritDoc ILanguageProfile.errorClassNames} */
  readonly errorClassNames = apiErrorClassNamesByStatus;

  /** {@inheritDoc ILanguageProfile.snippetLanguage} */
  readonly snippetLanguage = typescriptTarget;

  /** {@inheritDoc ILanguageProfile.hasOwnSnippetCall} TypeScript: the shared README call. */
  readonly hasOwnSnippetCall = false;

  /** {@inheritDoc ILanguageProfile.readmeSectionPlan} TypeScript: every section, in README order. */
  readonly readmeSectionPlan: readonly ReadmeSectionKind[] = readmeSectionPlan;

  /** {@inheritDoc ILanguageProfile.toBaseClassName} TypeScript: `BaseCharacters` (F21, M5c task 507). */
  readonly toBaseClassName = toBaseClassName;

  /**
   * @param typeScriptNamingService - cases every name the way the writer does.
   * @param resourceLayoutService - says which resources, methods and models are written, and where.
   * @param parts - the literal, `api.md` line and naming override services, the writer's own.
   */
  constructor(
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly resourceLayoutService: ResourceLayoutService,
    private readonly parts: ITypeScriptLanguageProfileParts,
  ) {}

  /** {@inheritDoc ILanguageProfile.declarationWriter} */
  get declarationWriter(): ISdkJsonDeclarationWriter {
    return this.parts.declarationWriter;
  }

  /**
   * {@inheritDoc ILanguageProfile.toMemberName}
   *
   * @remarks
   * TypeScript: a resource property or method, camelCase, e.g. `client.accounts.create`.
   */
  toMemberName(name: string, casing: ICasingModel): string {
    return this.typeScriptNamingService.toCamelCase(name, casing);
  }

  /**
   * {@inheritDoc ILanguageProfile.toArgumentName}
   *
   * @remarks
   * TypeScript: a positional argument, camelCase, e.g. `cardId`.
   */
  toArgumentName(name: string, casing: ICasingModel): string {
    return this.typeScriptNamingService.toParameterName(name, casing);
  }

  /**
   * {@inheritDoc ILanguageProfile.toClientOptionName}
   *
   * @remarks
   * TypeScript: a client option, camelCase, e.g. `apiKey`.
   */
  toClientOptionName(name: string, casing: ICasingModel): string {
    return this.typeScriptNamingService.toCamelCase(name, casing);
  }

  /**
   * {@inheritDoc ILanguageProfile.isClientOptionNameFree}
   *
   * @remarks
   * TypeScript: the option's camelCase name must not be a member of `Base<Client>` (the token replay
   * member is counted whether or not the client has an OAuth2 client-credentials scheme, which is
   * conservative), a name the constructor takes, or a scheme's `<scheme>Auth` helper. These are the
   * names `ClientMemberShapeService` refuses an option for.
   */
  isClientOptionNameFree(optionName: string, schemeNames: readonly string[]): boolean {
    const casing: ICasingModel = { initialisms: defaultInitialisms, overrides: [] };
    const takenNames = [
      ...clientMemberNames,
      ...tokenReplayMemberNames,
      ...constructorOptionNames,
      ...schemeNames.map((name) => this.typeScriptNamingService.toAuthHelperName(name, casing)),
    ];
    return !takenNames.includes(this.typeScriptNamingService.toCamelCase(optionName, casing));
  }

  /**
   * {@inheritDoc ILanguageProfile.isClientNameWritable}
   *
   * @remarks
   * TypeScript: a class name that starts with a letter and is no global type the SDK's source uses.
   */
  isClientNameWritable(organizationName: string): boolean {
    const className = this.toTypeName(organizationName, {
      initialisms: defaultInitialisms,
      overrides: [],
    });
    return /^[A-Z]/i.test(className) && !reservedTypeNames.includes(className);
  }

  /**
   * {@inheritDoc ILanguageProfile.isPackageNameWritable}
   *
   * @remarks
   * TypeScript: a name that is not empty and is no core module of Node, which npm refuses to publish.
   */
  isPackageNameWritable(packageName: string): boolean {
    return packageName !== '' && !nodeCoreModuleNames.includes(packageName);
  }

  /**
   * {@inheritDoc ILanguageProfile.toPropertyKey}
   *
   * @remarks
   * TypeScript: the key as written when it is an identifier, else single-quoted.
   */
  toPropertyKey(name: string): string {
    return this.typeScriptNamingService.toPropertyKey(name);
  }

  /**
   * {@inheritDoc ILanguageProfile.toTypeName}
   *
   * @remarks
   * TypeScript: PascalCase, e.g. `CursorIdPage`.
   */
  toTypeName(name: string, casing: ICasingModel): string {
    return this.typeScriptNamingService.toPascalCase(name, casing);
  }

  /**
   * {@inheritDoc ILanguageProfile.toTitleWords}
   *
   * @remarks
   * TypeScript: capitalised words, e.g. `Api Key`.
   */
  toTitleWords(name: string, casing: ICasingModel): string {
    return this.typeScriptNamingService.toTitleWords(name, casing);
  }

  /**
   * {@inheritDoc ILanguageProfile.toPageAliasName}
   *
   * @remarks
   * TypeScript: `<Item>s<PageClass>`, as the model naming service resolves it.
   */
  toPageAliasName(itemName: string, schemeName: string, casing: ICasingModel): string {
    return this.typeScriptNamingService.toPageAliasName(itemName, schemeName, casing);
  }

  /**
   * {@inheritDoc ILanguageProfile.toWebhookEventTypeName}
   *
   * @remarks
   * TypeScript: `<Resource><Method>Event`.
   */
  toWebhookEventTypeName(
    resourceClassName: string,
    method: IWebhookUnwrapMethodModel,
    casing: ICasingModel,
  ): string {
    return this.typeScriptNamingService.toWebhookEventTypeName(resourceClassName, method, casing);
  }

  /**
   * {@inheritDoc ILanguageProfile.toScalarLiteral}
   *
   * @remarks
   * TypeScript: a single-quoted string, or a number or boolean as written.
   */
  toScalarLiteral(value: string | number | boolean): string {
    return this.parts.literalTypeService.renderLiteral(value);
  }

  /**
   * {@inheritDoc ILanguageProfile.findWrittenStreaming}
   *
   * @remarks
   * TypeScript: its streaming model unless its `skip` leaves TypeScript out.
   */
  findWrittenStreaming(method: IMethodModel): IMethodStreamingModel | null {
    return findWrittenStreaming(method);
  }

  /**
   * {@inheritDoc ILanguageProfile.listWrittenResources}
   *
   * @remarks
   * TypeScript: the writer's resource locations.
   */
  listWrittenResources(model: ISdkModel): IResourceLocation[] {
    return this.resourceLayoutService.listWrittenResources(model);
  }

  /**
   * {@inheritDoc ILanguageProfile.listWrittenMethods}
   *
   * @remarks
   * TypeScript: those not excluded from TypeScript.
   */
  listWrittenMethods(methods: readonly IMethodModel[]): IMethodModel[] {
    return this.resourceLayoutService.listWrittenMethods(methods);
  }

  /**
   * {@inheritDoc ILanguageProfile.listCallParameters}
   *
   * @remarks
   * TypeScript: the SDK model's own, those excluded from TypeScript left out. The writer names and
   * places them as the model does; a rule it gains for that belongs here too.
   */
  listCallParameters(method: IMethodModel): IParameterModel[] {
    return method.parameters.filter(
      ({ excludedTargets }) => !excludedTargets.includes(this.target),
    );
  }

  /**
   * {@inheritDoc ILanguageProfile.listWrittenWebhookMethods}
   *
   * @remarks
   * TypeScript: those whose `skip` or `only` keeps TypeScript.
   */
  listWrittenWebhookMethods(resource: IResourceModel): IWebhookUnwrapMethodModel[] {
    return listWrittenWebhookMethods(resource);
  }

  /**
   * {@inheritDoc ILanguageProfile.applyNamingOverrides}
   *
   * @remarks
   * TypeScript: the `typescript` `type_name` renames, the writer's own memoised copy.
   */
  applyNamingOverrides(model: ISdkModel): ISdkModel {
    return this.parts.namingOverrideService.applyTypeNameOverrides(model);
  }

  /**
   * {@inheritDoc ILanguageProfile.listWrittenModels}
   *
   * @remarks
   * TypeScript: those not excluded from TypeScript.
   */
  listWrittenModels(resourcePath: readonly string[], model: ISdkModel): IModelDefinition[] {
    return this.resourceLayoutService.listWrittenModels(resourcePath, model);
  }

  /**
   * {@inheritDoc ILanguageProfile.listModelOnlyResourcePaths}
   *
   * @remarks
   * TypeScript: `$shared` and any resource excluded from TypeScript whose models are written.
   */
  listModelOnlyResourcePaths(model: ISdkModel): Array<readonly string[]> {
    return this.resourceLayoutService.listModelOnlyResourcePaths(model);
  }

  /**
   * {@inheritDoc ILanguageProfile.toModelOnlyFilePath}
   *
   * @remarks
   * TypeScript: `src/resources/<kebab-names...>.ts`.
   */
  toModelOnlyFilePath(resourcePath: readonly string[]): string {
    return this.resourceLayoutService.toModelOnlyFilePath(resourcePath);
  }

  /**
   * {@inheritDoc ILanguageProfile.isStreamedResponseKind}
   *
   * @remarks
   * TypeScript: server-sent events and JSON Lines.
   */
  isStreamedResponseKind(responseKind: ResponseKind): boolean {
    return streamedResponseKinds.includes(responseKind);
  }

  /**
   * {@inheritDoc ILanguageProfile.findResponseBodyTypeName}
   *
   * @remarks
   * TypeScript: `Response` for a binary or unread stream body, `string` for a text body.
   */
  findResponseBodyTypeName(responseKind: ResponseKind): string | null {
    return typeByResponseKind.get(responseKind) ?? null;
  }

  /**
   * {@inheritDoc ILanguageProfile.renderClientConstruction}
   *
   * @remarks
   * TypeScript: `const client = new Acme({ ... });`, one option a line with its comment after it, or
   * `new Acme()` when there is none.
   */
  renderClientConstruction(
    variableName: string,
    clientClassName: string,
    optionArguments: readonly IRenderedArgument[],
  ): string {
    if (optionArguments.length === 0) {
      return `const ${variableName} = new ${clientClassName}();`;
    }
    const lines = optionArguments.map(
      (argument) =>
        `  ${this.renderProperty(argument)},${argument.comment === null ? '' : ` // ${argument.comment}`}`,
    );
    return [`const ${variableName} = new ${clientClassName}({`, ...lines, '});'].join('\n');
  }

  /**
   * {@inheritDoc ILanguageProfile.renderEnvironmentRead}
   *
   * @remarks
   * TypeScript: `process.env['NAME']`.
   */
  renderEnvironmentRead(variable: string): string {
    return `process.env['${variable}']`;
  }

  /**
   * {@inheritDoc ILanguageProfile.renderParamsObject}
   *
   * @remarks
   * TypeScript: one object literal, `{ name: 'Jane' }`, keys quoted only when they are not
   * identifiers; `{}` for none.
   */
  renderParamsObject(params: readonly IRenderedArgument[]): string {
    if (params.length === 0) {
      return '{}';
    }
    return `{ ${params.map((param) => this.renderProperty(param)).join(', ')} }`;
  }

  /**
   * {@inheritDoc ILanguageProfile.renderArrayLiteral}
   *
   * @remarks
   * TypeScript: `[a, b]`.
   */
  renderArrayLiteral(itemSources: readonly string[]): string {
    return `[${itemSources.join(', ')}]`;
  }

  /**
   * {@inheritDoc ILanguageProfile.renderObjectLiteral}
   *
   * @remarks
   * TypeScript: the same object literal as a params object, `{ id: 'c1' }`.
   */
  renderObjectLiteral(fields: readonly IRenderedArgument[]): string {
    return this.renderParamsObject(fields);
  }

  /**
   * {@inheritDoc ILanguageProfile.renderIteration}
   *
   * @remarks
   * TypeScript: `for (const item of items) {`; the caller writes the closing brace.
   */
  renderIteration(itemName: string, iterableSource: string): string {
    return `for (const ${itemName} of ${iterableSource}) {`;
  }

  /**
   * {@inheritDoc ILanguageProfile.renderAsyncIteration}
   *
   * @remarks
   * TypeScript: `for await (const item of stream) {`; the caller writes the closing brace.
   */
  renderAsyncIteration(itemName: string, iterableSource: string): string {
    return `for await (const ${itemName} of ${iterableSource}) {`;
  }

  /**
   * {@inheritDoc ILanguageProfile.renderMcpServerSection}
   *
   * @remarks
   * TypeScript: the section of an SDK whose config sets `mcp_server`, `null` for any other.
   */
  renderMcpServerSection(model: ISdkModel): string | null {
    const mcpServer = model.typescriptTarget?.mcpServer ?? null;
    return mcpServer === null
      ? null
      : this.parts.mcpReadmeService.buildSdkReadmeSection(mcpServer, model);
  }

  /**
   * {@inheritDoc ILanguageProfile.renderApiMdTypes}
   *
   * @remarks
   * TypeScript: one `- <code><a href="./file">Name</a></code>` line a type.
   */
  renderApiMdTypes(filePath: string, typeNames: readonly string[]): string[] {
    return typeNames.map((name) => `- <code><a href="./${filePath}">${name}</a></code>`);
  }

  /** {@inheritDoc ILanguageProfile.renderApiMdMethodLine} */
  renderApiMdMethodLine(method: IMethodModel, owner: IApiMdMethodOwner, model: ISdkModel): string {
    return this.parts.typeScriptApiMdLineService.renderMethodLine(method, owner, model);
  }

  /**
   * {@inheritDoc ILanguageProfile.renderSnippet}
   *
   * @remarks
   * TypeScript: the README's usage form (E-10) with a top-level `await`: the default import, the
   * client, then the call with its result logged, its items looped over when it returns a page, or
   * its events when it streams. An empty params object, which the README keeps so an options
   * argument lands in place, is left off unless the signature requires it (`toCallArguments`).
   * @throws UnwritableSdkModelException, as an internal guard, when the shared call is missing.
   */
  renderSnippet({
    model,
    call,
    clientConstruction,
    isPaginated,
    isStreamed,
  }: ISnippetParts): string {
    if (call === null || clientConstruction === null) {
      throw new UnwritableSdkModelException(
        this.target,
        `the snippet of ${model.client.className}`,
        'a snippet without the shared call, which hasOwnSnippetCall: false always gives',
      );
    }
    const args = call.isParamsEmpty
      ? toCallArguments(call.method, call.args.slice(0, -1), [])
      : call.args;
    const callSource = `${call.callee}(${args.join(', ')})`;
    return [
      `import ${model.client.className} from '${requirePackageName(model, this.target)}';`,
      '',
      clientConstruction,
      '',
      ...this.renderSnippetUse(callSource, call.method, isPaginated, isStreamed),
    ].join('\n');
  }

  /**
   * Writes what a snippet does with its call: loops over a page's items or a stream's events, or
   * logs the result, its `docs.response_property` when that reads with a dot.
   *
   * @param callSource - the call, as source text.
   * @param method - the method called.
   * @param isPaginated - whether the call returns a page.
   * @param isStreamed - whether the call streams.
   * @returns the lines.
   */
  private renderSnippetUse(
    callSource: string,
    method: IMethodModel,
    isPaginated: boolean,
    isStreamed: boolean,
  ): string[] {
    const { result, item, stream, event } = snippetNames;
    if (isPaginated) {
      return [this.renderAsyncIteration(item, callSource), `  console.log(${item});`, '}'];
    }
    if (isStreamed) {
      return [
        `const ${stream} = await ${callSource};`,
        this.renderAsyncIteration(event, stream),
        `  console.log(${event});`,
        '}',
      ];
    }
    const property = method.docsResponseProperty;
    const isPropertyLogged = typeof property === 'string' && snippetPropertyPattern.test(property);
    const logged = isPropertyLogged ? `${result}.${property}` : result;
    return [`const ${result} = await ${callSource};`, '', `console.log(${logged});`];
  }

  /**
   * Writes one property of an object literal: the key and the value. The separator, the comment and
   * the closing are the caller's.
   *
   * @param argument - the rendered argument.
   * @returns `key: value`.
   */
  private renderProperty({ name, valueSource }: IRenderedArgument): string {
    return `${this.toPropertyKey(name)}: ${valueSource}`;
  }
}
