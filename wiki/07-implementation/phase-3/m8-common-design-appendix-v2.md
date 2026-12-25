---
title: M8 common modules design appendix 1 (v2) — canonical seam signatures
version: 2
status: draft 2026-12-24, awaiting the maintainer's review
milestone: M8
---

# M8 common modules design, appendix 1: seam signatures

This page continues the [M8 common design](m8-common-design-v2.md) for **stainlex**, the open-source SDK generator
with the full functionality of Stainless and native `stainless.yml` migration. It is the **single canonical copy** of
every signature M8 v2 exports. The plan's tasks pin each symbol to its file and to a section here and never restate
the body. A change after approval is a dated note here and on each consuming feature page (M9, M10, M11, M20).

JSDoc is omitted (each file carries it). One interface per file under `interfaces/`, named after it (`i-thing.ts`).
Types in a code block that a task must confirm against today's code before writing are marked `// confirm`.

---

## A. Config interfaces (`@stainlex/config`, tasks 704, 705)

The schema already validates every key (`targets-config.schema.ts`); these interfaces only type them. Names follow
the config's snake_case keys, as every existing `I*Config` does.

```ts
// i-typescript-options.ts gains one member (704)
readonly mcp_server?: boolean | IMcpServerConfig;

export interface IMcpServerConfig {
  readonly package_name?: string;
  readonly enable_code_tool?: boolean;
  readonly enable_docs_tool?: boolean;
  readonly enable_get_agentic_help_tool?: boolean;
  readonly generate_cloudflare_worker?: boolean;
  readonly instructions?: string;
  readonly oauth_resource_metadata?: IMcpOAuthResourceMetadataConfig;
  readonly code_exec_permissions?: IMcpCodeExecPermissionsConfig;
  readonly oauth_authorization_flow?: IMcpOAuthAuthorizationFlowConfig;
  readonly publish?: IMcpServerPublishConfig;
  readonly host?: IMcpServerHostConfig;
}
export interface IMcpOAuthResourceMetadataConfig { readonly authorization_servers?: readonly string[]; readonly scopes_supported?: readonly string[]; }
export interface IMcpCodeExecPermissionsConfig { readonly allow_http_gets?: boolean; readonly allowed_methods?: readonly string[]; readonly blocked_methods?: readonly string[]; }
export interface IMcpOAuthAuthorizationFlowConfig { readonly token_url?: string; readonly authorization_url?: string; readonly scopes?: readonly string[]; }
export interface IMcpServerPublishConfig extends ISharedPublishConfig {
  readonly docker?: boolean | string | IMcpDockerPublishConfig;
}
export interface IMcpDockerPublishConfig { readonly image_name?: string; readonly registry?: string; readonly release_environment?: string; }
export interface IMcpServerHostConfig { readonly stainless?: boolean }

// 705: `outputFormats` (target-schema-fragments.constant.ts) becomes `as const`; the type is exported beside it
export type CliOutputFormatName = (typeof outputFormats)[number];
export interface ICliTargetConfig extends ISkippableTargetConfig {
  readonly edition?: string;
  readonly binary_name?: string;
  readonly default_format?: CliOutputFormatName;
  readonly default_json_get_format?: CliOutputFormatName;
  readonly default_error_format?: CliOutputFormatName;
  readonly options?: ICliGoSdkOptionsConfig;
  readonly publish?: ICliPublishConfig;
}
export interface ICliGoSdkOptionsConfig { readonly go_module_path_override?: string; readonly go_sdk_package?: string; readonly go_sdk_version?: string; readonly go_language_version?: string; }
export interface ICliPublishConfig extends ISharedPublishConfig {
  readonly release_environment?: string;
  readonly macos?: boolean;                       // confirm the schema's object form, else add its interface
  readonly homebrew?: ICliHomebrewPublishConfig;
}
export interface ICliHomebrewPublishConfig { readonly tap_repo?: string; readonly homepage?: string; readonly description?: string; }
// i-targets-config.ts: `readonly cli?: ICliTargetConfig;` (was ISkippableTargetConfig)

export interface IResourceMcpConfig { readonly tags?: readonly string[] }
export interface IMethodMcpConfig extends IResourceMcpConfig {
  readonly tool_name?: string;
  readonly description?: string;
}
export interface IMethodCliConfig { readonly enabled?: boolean; readonly filter?: string; readonly format?: CliOutputFormatName; }
// i-resource-config.ts gains: readonly mcp?: boolean | IResourceMcpConfig;
// i-method-config.ts gains:   readonly mcp?: boolean | IMethodMcpConfig; readonly cli?: IMethodCliConfig;
```

`ICliGoSdkOptionsConfig` is named for its place (`targets.cli.options`), not v1's `IGoSdkOptionsConfig`, because
`IGoOptionsConfig` already exists for `targets.go.options` (names page item). Whether the method `cli.format` enum
gains `jsonl` follows F30's dated resolution; task 705 reads it and changes nothing if F30 has none (U-8).

## B. SDK model (`@stainlex/sdk-model`, tasks 706–709)

```ts
// i-sdk-model.ts gains two members
typescriptTarget: ITypeScriptTargetModel | null;   // 706
cliTarget: ICliTargetModel | null;                 // 707

export interface ITypeScriptTargetModel extends IConfiguredTargetModel { mcpServer: IMcpServerModel | null }
export interface IMcpServerModel {
  packageName: string;                // package_name, else `<typescript package_name>-mcp` (mcp.md; SAPI `@stainless-api/mcp` is a set value)
  isCodeToolEnabled: boolean;         // default true ([SCH])
  isDocsToolEnabled: boolean;         // default true ([SCH])
  isCloudflareWorkerGenerated: boolean;
  instructions: string | null;
  oauthResourceMetadata: IMcpOAuthResourceMetadataModel | null;
  oauthAuthorizationFlow: IMcpOAuthAuthorizationFlowModel | null;
  codePermissions: IMcpCodePermissionsModel;
  docker: IMcpDockerPublishingModel | null;
}
export interface IMcpOAuthResourceMetadataModel { authorizationServers: readonly string[]; scopesSupported: readonly string[] | null; }
export interface IMcpOAuthAuthorizationFlowModel { tokenUrl: string | null; authorizationUrl: string | null; scopes: readonly string[]; }
export interface IMcpCodePermissionsModel {
  isHttpGetAllowed: boolean | null;               // null: not set
  allowedMethodPatterns: readonly string[] | null; // null: not set; regexes tested with RegExp.test (SAPI methods.ts:166-179)
  blockedMethodPatterns: readonly string[];
}
export interface IMcpDockerPublishingModel {
  imageName: string;
  registry: string;                   // default docker.io ([SCH])
  releaseEnvironment: string | null;
}

export enum CliOutputFormat { auto = 'auto', explore = 'explore', json = 'json', jsonl = 'jsonl', pretty = 'pretty', raw = 'raw', yaml = 'yaml' }
export interface ICliGoSdkDependencyModel { goSdkPackage?: string; goSdkVersion?: string; goModulePathOverride?: string; goLanguageVersion?: string; }
export interface ICliTargetModel extends IConfiguredTargetModel, ICliGoSdkDependencyModel {
  edition: string;                    // absent means cli.2025-10-08 (cli.md)
  binaryName: string;                 // set, else derived by M10 D209's rule, resolved here (R56)
  isBinaryNameDerived: boolean;       // names to confirm (731); M10 793 raises its Note from these flags
  productionRepo: string | null;      // set, else the Go repo with `-go` swapped for `-cli` (M10 D209)
  isProductionRepoDerived: boolean;
  repositorySlug: string | null;      // resolved in the model, as goTarget does
  defaultFormat?: CliOutputFormat;
  defaultJsonGetFormat?: CliOutputFormat;
  defaultErrorFormat?: CliOutputFormat;
}
// i-method-model.ts gains (707, 708):  cli: IMethodCliModel;  mcp: IMcpExposureModel;
// i-resource-model.ts gains (708):     mcp: IMcpResourceExposureModel;
export interface IMethodCliModel {
  isEnabled: boolean;                 // default true ([SCH])
  filter?: string;
  format?: CliOutputFormat;
}
export interface IMcpResourceExposureModel {   // i-mcp-resource-exposure-model.ts
  isExposed: boolean;                 // false only when `mcp: false` is set here or on an ancestor resource
  tags: readonly string[];            // ancestor tags first, then its own
}
export interface IMcpExposureModel extends IMcpResourceExposureModel {   // i-mcp-exposure-model.ts
  toolName: string | null;
  description: string | null;
}
// i-property-model.ts gains (707): cliDataAliases: readonly string[];   // from x-stainless-cli-data-alias (M10 A.23)
// i-target-package-model.ts gains (709)
directory: string;                    // '.' for a target's root package; 'packages/mcp-server' for the MCP package
releaseAssetPattern: string | null;   // a file uploaded to the GitHub release (the `.mcpb`), set by M9 757; name to confirm
```

The MCP package entry (709): when `typescriptTarget.mcpServer` is non-null, `targetPackages` gains
`{ target: 'typescript', packageName: mcpServer.packageName, directory: 'packages/mcp-server', registries: [<the
TypeScript target's npm registry entry>], releaseAssetPattern: null }`, after the root entry. 706 resolves
`targets.node.options.mcp_server` through `nodeTargetSynonyms`. `ICliTargetModel.publish` (`IRegistryPublishingModel`)
is added by M10 820. The method `cli.format` schema choice reuses `outputFormats` (705), so `jsonl` is accepted.

## C. Writer kit (`@stainlex/writer-kit`, tasks 714–717, 720, 722, 723, 733, 734)

```ts
// ports/target-writer.port.ts, narrowed (734): every writer, incl. M20's docs target
export interface ITargetWriter {
  readonly target: string;
  readonly releaseState: TargetReleaseState;
  readonly checkCommands: readonly ITargetCheckCommand[];
  readonly ownedPaths: readonly string[] | null;          // null on every SDK writer; M20 1542 gives it behaviour
  isSdkJsonNeeded(model: ISdkModel): boolean;             // name to confirm; TypeScript: mcpServer !== null
  inspect(model: ISdkModel): ITargetInspection;
  write(model: ISdkModel, context: ITargetWriterContext): Promise<readonly IOutputFile[]>;
}
// ports/sdk-target-writer.port.ts (734; 717 adds the two snippet members)
export interface ISdkTargetWriter extends ITargetWriter {
  readonly languageProfile: ILanguageProfile;
  readonly reservedTypeNames: readonly string[];
  readonly readmeCheckCommand: IToolCommand | null;
  buildCheckConfigFiles(model: ISdkModel, context: ICheckConfigContext): readonly IOutputFile[];
  readonly snippetCheckCommand: IToolCommand | null;      // mirrors readmeCheckCommand (M20 S6)
  buildSnippetCheckFiles(model: ISdkModel, context: ICheckConfigContext): readonly IOutputFile[];
}
export function isSdkTargetWriter(writer: ITargetWriter): writer is ISdkTargetWriter;   // core narrows README, api.md,
// reserved-name and README-check paths with it; tools/generate-support-matrix.mjs accepts a writer with no profile

// interfaces/i-method-call.ts (714; moved from artefacts' IReadmeExampleCall, which is deleted)
export interface IMethodCall { callee: string; args: string[]; method: IMethodModel }
// services/method-call-render.service.ts (714; moved from artefacts' ReadmeExampleCallService, behaviour unchanged)
export class MethodCallRenderService {
  constructor(languageProfile: ILanguageProfile);
  build(model: ISdkModel, target: IMethodCallTarget, values: MethodCallValues): IMethodCall;
  toLiteral(value: JsonValue): string;
}
export interface IMethodCallTarget { resourcePath: readonly string[]; methodName: string }
export type MethodCallValues = Readonly<Record<string, JsonValue>>;   // confirm against ReadmeSuppliedValues before merging the two

// ports/language-profile.port.ts gains two required members (715; all three shipped profiles implement them)
readonly snippetLanguage: string | null;          // SDKJSON key prefix: 'typescript', 'python', 'go', 'cli'
renderSnippet(parts: ISnippetParts): string;      // a whole program, LF line ends, no trailing LF
readonly declarationWriter?: ISdkJsonDeclarationWriter;   // 718; M20 1570 implements
// interfaces/i-target-writer-context.ts gains (720, 733)
sdkJson: ISdkJson | null;                                 // non-null only when the writer's isSdkJsonNeeded(model)
dependencyReleases: ReadonlyMap<string, IDependencyRelease>;   // keyed by dependency target (M10 S6)
export interface IDependencyRelease {   // i-dependency-release.ts
  version: string;                    // from the dependency output's release manifest (733)
  goSumLines: readonly string[];      // empty in build; M10 833 fills it in action release mode
}
// interfaces/i-check-config-context.ts gains (733)
resolveDependencyOutputPath(target: string): string;      // M10 S4: the check-only go.work

export interface ISnippetParts {
  model: ISdkModel;
  call: IMethodCall;
  clientConstruction: string;         // README form (ReadmeSnippetService.buildClientConstruction, moved with 714)
  isPaginated: boolean;
  isStreamed: boolean;
}
// services/code-snippet.service.ts (715)
export class CodeSnippetService {
  constructor(parts: ICodeSnippetParts);
  renderMethodSnippets(model: ISdkModel, located: ILocatedResourceMethod): ICodeSnippetSet | null; // null: not documented or not written
}
export interface ICodeSnippetParts {
  languageProfile: ILanguageProfile;
  methodCallRenderService: MethodCallRenderService;
  testValueDeriverService: TestValueDeriverService;
  testValueLiteralService: TestValueLiteralService;
  createTypeReader(model: ISdkModel): ITestValueTypeReader;
}
export interface ILocatedResourceMethod { resourcePath: readonly string[]; method: IMethodModel }
export interface ICodeSnippetSet {   // rendered output; sdk-model's ICodeSnippetModel { target; code } is its input
  language: string;                   // the profile's snippetLanguage
  defaultSnippet: string;             // x-stainless-snippets[language] verbatim when present, else generated
  customSnippets: readonly INamedSnippet[];   // one per x-stainless-examples entry carrying this language, spec order
}
export interface INamedSnippet { name: string; content: string }   // name: the example title, else `Example <n>` (U-5)
// services/test-value-literal.service.ts (715): TestValue -> source text through the profile's literal members
export class TestValueLiteralService { constructor(languageProfile: ILanguageProfile); render(value: TestValue): string | null }
// services/http-snippet.service.ts (716)
export class HttpSnippetService {
  constructor(testValueDeriverService: TestValueDeriverService);
  renderCurl(model: ISdkModel, located: ILocatedResourceMethod): string | null;
}
// services/wire-name.test-value-type-reader.ts (716): ITestValueTypeReader keyed by wire names, every property written

// core (733): a dependency target's excludedTargets cascade to the dependent's model copy before inspect
// (`cli` -> `go`, from targetDependencies); dependencies are written and skipped first.
```

## D. SDKJSON and docs search (types and projection in `@stainlex/writer-kit`, builder in `@stainlex/sdk-json`, tasks 718–720)

Field names are Stainless's (external contract), written fresh from the consumers in appendix 2 §B. The interfaces
are flat files in `writer-kit/src/interfaces/` (`i-sdk-json.ts`, `i-sdk-json-resource.ts`, ...), so targets read them.

```ts
export interface ISdkJson {
  name: string;
  kind: 'spec';
  security_schemes: readonly ISdkJsonSecurityScheme[];
  resources: Readonly<Record<string, ISdkJsonResource>>;          // model order
  diagnostics: Readonly<Record<string, readonly ISdkJsonDiagnostic[]>>;   // always {} (U-6)
  metadata: Readonly<Record<string, ISdkJsonLanguageMetadata>>;   // per language
  readme: Readonly<Record<string, string>>;                       // per language: the README the target writes
  decls: Readonly<Record<string, Readonly<Record<string, ISdkJsonDeclaration>>>>;   // empty until a declarationWriter exists
  snippets: Readonly<Record<string, Readonly<Record<string, ISdkJsonSnippetSet>>>>; // '<language>.default', 'http.curl'
  snippetResponses: Readonly<Record<string, Readonly<Record<string, ISdkJsonSnippetResponseSet>>>>; // 'http' only
  docs: ISdkJsonDocs;
}
export interface ISdkJsonDocs { languages: readonly string[] }   // configured snippet languages plus 'http' (docs-ui routing.ts:197)
export interface ISdkJsonResource {
  kind: 'resource'; name: string; title: string; stainlessPath: string; configRef: string;
  methods: Readonly<Record<string, ISdkJsonMethod>>;
  models: Readonly<Record<string, ISdkJsonModel>>;
  subresources?: Readonly<Record<string, ISdkJsonResource>>;
}
export interface ISdkJsonMethod {
  kind: 'http_method'; name: string; stainlessPath: string; configRef: string; oasRef: string;
  httpMethod: string; endpoint: string; summary: string | null; description: string | null;
  deprecated: string | boolean; security: readonly ISdkJsonSecurityRequirement[];
}
export interface ISdkJsonModel { kind: 'model'; name: string; stainlessPath: string; isImplicit: boolean; oasRef: string }
export interface ISdkJsonSecurityScheme { type: SdkJsonSecuritySchemeType; name: string; title: string; header: string | null; example: string | null }
export enum SdkJsonSecuritySchemeType { bearer = 'bearer', query = 'query', header = 'header', oauth2 = 'oauth2', basic = 'basic', digest = 'digest' }
export interface ISdkJsonSecurityRequirement { scheme: string; scopes: readonly string[] }   // U-7
export interface ISdkJsonLanguageMetadata { repo_url: string | null; code_url: string | null; package_title: string; version: string; install: string }
export interface ISdkJsonSnippet { content: string }
export type ISdkJsonSnippetSet = { readonly default: ISdkJsonSnippet } & Readonly<Record<`custom:${string}`, ISdkJsonSnippet>>;
export interface ISdkJsonSnippetResponse { status: number; content: string; contentType: string }
export type ISdkJsonSnippetResponseSet = { readonly default: readonly ISdkJsonSnippetResponse[] } & Readonly<Record<`custom:${string}`, readonly ISdkJsonSnippetResponse[]>>;
export interface ISdkJsonDiagnostic { level: string; message: string }
export interface ISdkJsonDeclaration { kind: string; stainlessPath: string }   // the base; each declarationWriter extends it

// writer-kit port (718): ports/sdk-json-declaration-writer.port.ts
export interface ISdkJsonDeclarationWriter {
  writeMethodDeclaration(model: ISdkModel, located: ILocatedResourceMethod, stainlessPath: string): ISdkJsonDeclaration;
  writeModelDeclaration(model: ISdkModel, definition: IModelDefinition, stainlessPath: string): ISdkJsonDeclaration;
}

**Erratum (2026-12-25, M20 task 1570):** the port has one method, `writeDeclarations(request)`; the code is the source of truth.

// packages/sdk-json (core only)
export interface ISdkJsonSnippetSource { language: string; codeSnippetService: CodeSnippetService; languageProfile: ILanguageProfile }
export class SdkJsonService {
  constructor(httpSnippetService: HttpSnippetService);
  build(model: ISdkModel, sources: readonly ISdkJsonSnippetSource[], readmes: Readonly<Record<string, string>>): ISdkJson;
  serialize(sdkJson: ISdkJson): string;            // two-space JSON in build order, trailing LF
}

// writer-kit (719): docs search, mux-ts local-docs-search.ts:8-25
export interface IDocsSearchMethodEntry {
  name: string; endpoint: string; httpMethod: string; summary: string; description: string;
  stainlessPath: string; qualified: string;        // e.g. client.video.assets.create (the primary language's call)
  params?: readonly string[]; response?: string; markdown?: string;
  perLanguage?: Readonly<Record<string, IDocsSearchLanguageEntry>>;
}
export interface IDocsSearchLanguageEntry { method?: string; example?: string }
export class DocsSearchService {
  toMethodEntries(sdkJson: ISdkJson, model: ISdkModel, primaryLanguage: string): IDocsSearchMethodEntry[]; // drops mcp.isExposed false
  toReadmeEntries(sdkJson: ISdkJson): IDocsSearchReadmeEntry[];
  serializeEntries(entries: readonly IDocsSearchMethodEntry[]): string;   // a JSON array, build order, LF
}
export interface IDocsSearchReadmeEntry { language: string; content: string }   // M9 S-3's IDocsIndexReadme
export function createSdkJsonModule(): ISdkJsonModule;                         // packages/sdk-json
export interface ISdkJsonModule { sdkJsonService: SdkJsonService }

// core (720): ITargetModules gains snippetSources: readonly ISdkJsonSnippetSource[]; no ICoreModule member
```

How the entries are emitted into the MCP package is M9's (750: `src/docs-index.json` from `serializeEntries`); its
module reads `context.sdkJson` and calls `DocsSearchService`.

**Erratum 2026-12-25 (M8 tasks 718, 720, lane E review M-7).** As built: `ISdkJsonMethod` and `ISdkJsonModel` gain
`title: string`; `ISdkJsonResource.subresources` is required (`{}` when empty); `ISdkJsonDeclaration` gains
`qualified?: string` (DP `packages/docs-search/src/indexer.ts:89,148@5ae2b1f`); `ISdkJsonMethod.endpoint` is
`<httpMethod> <path>` (appendix 2 erratum). `SdkJsonService`'s constructor takes `ISdkJsonParts` (resource, snippet
and metadata services) in place of `HttpSnippetService`; `build` and `serialize` are as above. Core's
`SdkJsonBuildService.buildIfNeeded` reads every configured target (`ITargetBuildInputs.configuredTargets`), not the
ones `--target` selects.

## E. Conformance driver protocols (`@stainlex/writer-kit`, tasks 722, 723)

```ts
// ports/conformance-driver.port.ts: IConformanceDriver gains two optional members (722)
readonly buildTarget?: string;                  // the config target the overlay writes and builds; default `target`
readonly dependencyTargets?: readonly string[];  // targets written beside this one, each by its own driver's
                                                 // sdkDirectoryName, fixtureOverlayDefault and same-named build variant
// interfaces (723)
export enum CliBodyInput { flags = 'flags', stdin = 'stdin' }
export interface ICliFlagEntry { argument: string; flag: string }          // dotted scenario argument -> --flag
export interface ICliCommandEntry { target: string; commandPath: string[]; flags: ICliFlagEntry[]; bodyInput: CliBodyInput }
export interface ICliCommandMap { binaryName: string; commands: ICliCommandEntry[] }
export enum McpDriverTransport { stdio = 'stdio', http = 'http' }
export interface IMcpDriverManifest {
  serverCommand: string[];            // argv starting the built server, relative to the fixture root
  transport: McpDriverTransport;
  codeToolName: string;               // execute (observed)
  docsToolName: string;               // search_docs (observed)
  methods: IConformanceMethodName[];
}
// interfaces/i-mcp-scenario-step.ts (723): M9 design 2 §1 S-5's step (listTools, callTool with name, arguments,
// expected text or error); the fields are M9's, landed here so the harness and M9's driver share one type
// test/support/mcp-stdio-session.mts (727): createMcpStdioSession(request: IMcpStdioSessionRequest): Promise<IMcpStdioSession>
//   request { command, args, cwd, env, requestTimeoutMs }; session listTools(), callTool(name, input), stdoutLines(),
//   stderrText(), close()  (M11 design §7)
```

These files are written by each driver's `files(model)` (`conformance-driver.port.ts:90`), never into customer
output: the CLI driver writes `cli-command-map.json` (M10 817), the `mcp` driver its manifest (M9 762). The CLI driver
is `target: 'cli'`, `dependencyTargets: ['go']`, one variant `v2` with empty options; the harness builds Go with Go's
`v2` (`go-conformance-driver.constant.ts:9`). The `mcp` driver ships from target-typescript: `target: 'mcp'`,
`buildTarget: 'typescript'`, variant `{ name: 'mcp', targetOptions: { mcp_server: true } }`. The shared client runs on
`@modelcontextprotocol/client` 2.6.0 (U-10).

## F. Naming subpath (task 711; TypeScript needs none under D190)

```ts
// packages/targets/go/src/naming.ts; package.json exports "./naming" (union of M8 and M10 791; confirmed 2026-12-24)
export { GoNamingService } from './services/go-naming.service.js';
export type { IGoNamingContext } from './interfaces/i-go-naming-context.js';
export { GoLanguageProfile } from './services/go.language-profile.js';
export { defaultGoLanguageVersion } from './constants/go-target.constant.js';
export type { IGoModuleRequirement } from './interfaces/i-go-module-requirement.js';
export type { IGoModuleSum } from './interfaces/i-go-module-sum.js';
export { ModulePathService } from './services/module-path.service.js';
export { SurfaceSelectionService } from './services/surface-selection.service.js';
export { GoSurface } from './enums/go-surface.enum.js';
export { goAutoPagingSuffix } from './constants/go-pagination.constant.js';
export { goStreamingMethodSuffix, isStreamOnly } from './constants/go-streaming.constant.js';
```

`tools/check-file-placement.mjs`: a specifier matching `^@stainlex/target-[a-z]+/naming$` is allowed from any
`packages/targets/*/src/`; every other `@stainlex/target-*` specifier stays forbidden there, and `artefacts` still
imports no target. 711 confirms each export before writing it; a missing one is reported, not invented.
