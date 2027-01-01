import type { IOutputFile } from '@stainlex/writer-kit';

import { toLogCredentialLines } from '../constants/go-credential-names.constant.js';
import { goSurfaceTemplateSlots } from '../constants/go-surface-template-slots.constant.js';
import {
  goOptionsMemberName,
  newSdkVersion,
  resolveGoClientName,
} from '../constants/go-target.constant.js';
import { requestConfigSlotFields } from '../constants/go-taken-option-names.constant.js';
import {
  hasSecuritySelection,
  listWrittenChildResources,
} from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import type { GoClientOptionsService } from './go-client-options.service.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoSourceRenderer } from './go-source-renderer.service.js';
import type { GoSourceService } from './go-source.service.js';

/**
 * The fields `Clone` copies before the client options' own (H:internal/requestconfig/requestconfig.go:587-594@8dd4897),
 * and `Body`, which H's `Clone` drops (ruling R33, M18 task 1398, UNCONFIRMED: no pin copies it). With
 * it, and `WithJSONSet`/`WithJSONDel` discarding the request's built body, SL's body cursor set on the
 * clone (SL:pagination.go:739-744@ae48daa2) is the body the next page sends.
 */
const fixedCloneFields: ReadonlyArray<readonly string[]> = [
  ['MaxRetries:', 'cfg.MaxRetries,'],
  ['RequestTimeout:', 'cfg.RequestTimeout,'],
  ['Context:', 'ctx,'],
  ['Request:', 'req,'],
  ['BaseURL:', 'cfg.BaseURL,'],
  ['HTTPClient:', 'cfg.HTTPClient,'],
  ['Middlewares:', 'cfg.Middlewares,'],
  ['Body:', 'cfg.Body,'],
];

/** The client section's function that reads the defaults from the environment (H:client.go:34@8dd4897). */
const defaultClientOptionsName = 'DefaultClientOptions';

/**
 * Writes the client's files and the client parts of the runtime templates:
 * `internal/version.go`, `aliases.go`, and the `client.go`, `requestconfig.go` and
 * `requestoption.go` slots, each in the v2 shape of the reference SDK (H, hypeman-go v0.21.0,
 * `8dd4897`), and on v1 in O's (OneBusAway go-sdk v1.16.0, `f279718`), which differs only in
 * holding the client and its services by pointer.
 *
 * @remarks
 * The client reads `<PREFIX>_BASE_URL`, each option's environment variable and
 * `<PREFIX>_CUSTOM_HEADERS`, in that order, after selecting the first environment
 * (H:client.go:34-52@8dd4897). The first default is `WithHTTPClient(defaultHTTPClient())`
 * (H:client.go:35@8dd4897), from the runtime's `default_http_client.go`, which carries the generated
 * banner (H:default_http_client.go:1@8dd4897): a cloned default transport with a 10-minute
 * response-header timeout. A's older `client.go` lacks it (A:client.go:32@80df704), a vintage
 * difference.
 */
export class GoClientFileService {
  /**
   * @param goNamingService - names the client's types, fields and option functions.
   * @param goSourceService - aligns, wraps and imports as gofmt does.
   * @param goSourceRenderer - lays out the whole files it writes, as gofmt does.
   * @param goClientOptionsService - writes the environment and option functions.
   */
  constructor(
    private readonly goNamingService: GoNamingService,
    private readonly goSourceService: GoSourceService,
    private readonly goSourceRenderer: GoSourceRenderer,
    private readonly goClientOptionsService: GoClientOptionsService,
  ) {}

  /**
   * Writes `internal/version.go`, the version the `User-Agent` and the platform headers send
   * (H:internal/version.go@8dd4897).
   *
   * @param context - the SDK.
   * @returns the file.
   */
  buildVersionFile(context: IGoSdkContext): IOutputFile {
    return {
      path: 'internal/version.go',
      content: `${context.header}${this.goSourceRenderer.renderFile({
        packageName: 'internal',
        imports: [],
        declarations: [`const PackageVersion = "${newSdkVersion}" // x-release-please-version`],
      })}`,
    };
  }

  /**
   * Writes `aliases.go`: `Error`, then the aliases of the `shared` types, and on v2 the private
   * embedding aliases before them (H:aliases.go:1-37@8dd4897; O:aliases.go:1-10@f279718, where v1
   * has no `packages/param`).
   *
   * @param context - the SDK.
   * @param sharedAliases - the aliases of the `shared` types (`SharedFileService`), none on v1.
   * @returns the file.
   */
  buildAliasesFile(context: IGoSdkContext, sharedAliases: readonly string[]): IOutputFile {
    const isV2 = context.namingContext.surface === GoSurface.v2;
    const file = this.goSourceRenderer.renderFile({
      packageName: context.packageName,
      imports: [
        `${context.modulePath}/internal/apierror`,
        ...(isV2 ? [`${context.modulePath}/packages/param`] : []),
        ...(sharedAliases.length === 0 ? [] : [`${context.modulePath}/shared`]),
      ],
      declarations: this.listAliasDeclarations(context.namingContext.surface, sharedAliases),
    });
    return { path: 'aliases.go', content: `${context.header}${file}` };
  }

  /**
   * Lists the names `aliases.go` and the client section of `client.go` declare in the root package,
   * for the name-clash check.
   *
   * @param surface - the SDK's surface.
   * @param clientName - the client struct's name (`resolveGoClientName`).
   * @returns the names; the aliases of the `shared` types are listed with their models, and the
   *   client section's are the struct, `DefaultClientOptions` and `New<Name>` (`buildClientSlot`).
   */
  listRootDeclaredNames(surface: GoSurface, clientName: string): string[] {
    return [
      ...this.goSourceService.listTopLevelNames(this.listAliasDeclarations(surface, []).join('\n')),
      clientName,
      defaultClientOptionsName,
      `New${clientName}`,
    ];
  }

  /** `aliases.go`'s declarations: v2's private aliases of the param embeds, `Error`, then the shared aliases. */
  private listAliasDeclarations(surface: GoSurface, sharedAliases: readonly string[]): string[] {
    return [
      ...(surface === GoSurface.v2
        ? [
            '// aliased to make [param.APIUnion] private when embedding\ntype paramUnion = param.APIUnion',
            '// aliased to make [param.APIObject] private when embedding\ntype paramObj = param.APIObject',
          ]
        : []),
      'type Error = apierror.Error',
      ...sharedAliases,
    ];
  }

  /**
   * Fills the client slots of the runtime templates.
   *
   * @param context - the SDK.
   * @returns the text of each slot by name: the surface's own lines (`goSurfaceTemplateSlots`),
   *   then `client`, `config-fields`, `clone-fields`, `client-options`, `request-defaults`,
   *   `retry-decision`, `retry-wait`, `retry-imports` and `escape-html`: `escape_html_in_json` (default true,
   *   config-reference-targets.md:129) as the fallback JSON encoder's `SetEscapeHTML`
   *   (O:internal/requestconfig/requestconfig.go:144@f279718, the default). Only params with no
   *   encoding of their own reach that encoder; whether `false` also changes what `apijson` and
   *   `param` encode is UNCONFIRMED (no pin sets it). Under per-endpoint security `RequestConfig`
   *   also holds the alternative `WithSecurity` selected, which `Clone` keeps for the next page.
   */
  buildSlots(context: IGoSdkContext): ReadonlyMap<string, string> {
    const {
      model: { client },
      namingContext,
    } = context;
    const optionFieldNames = client.options.map((option) =>
      this.goNamingService.toExportedName(option.name, namingContext),
    );
    const optionFieldTypes = this.goClientOptionsService.listConfigFieldTypes(client);
    const isSecuritySelected = hasSecuritySelection(client);
    return new Map([
      ...goSurfaceTemplateSlots[namingContext.surface],
      ['client', this.buildClientSlot(context)],
      ['log-credentials', toLogCredentialLines(context.model)],
      [
        'config-fields',
        this.joinLines(
          this.goSourceService.alignColumns(
            [
              ...requestConfigSlotFields.map(({ name, type }) => [name, type]),
              ...optionFieldNames.map((name, index) => [name, optionFieldTypes[index] ?? 'string']),
              ...(isSecuritySelected ? [['selectedSecurity', 'SecurityAlternative']] : []),
            ],
            '\t',
          ),
        ),
      ],
      [
        'clone-fields',
        this.joinLines(
          this.goSourceService.alignColumns(
            [
              ...fixedCloneFields,
              ...optionFieldNames.map((name) => [`${name}:`, `cfg.${name},`]),
              ...(isSecuritySelected ? [['selectedSecurity:', 'cfg.selectedSecurity,']] : []),
            ],
            '\t\t',
          ),
        ),
      ],
      ['client-options', this.goClientOptionsService.buildOptionFunctions(context)],
      ['request-defaults', this.goClientOptionsService.buildRequestDefaults(context)],
      ['retry-decision', this.goClientOptionsService.buildRetryDecision(context)],
      ['retry-wait', this.goClientOptionsService.buildRetryWait(context)],
      ['retry-imports', this.goClientOptionsService.buildRetryImports(context)],
      [
        'escape-html',
        `\t\tencoder.SetEscapeHTML(${String(context.model.goTarget?.escapeHtmlInJson ?? true)})`,
      ],
    ]);
  }

  /**
   * Names the optional runtime files the SDK needs (`GoClientOptionsService`).
   *
   * @param context - the SDK.
   * @returns the files' paths in the SDK.
   */
  listOptionalFilePaths(context: IGoSdkContext): string[] {
    return this.goClientOptionsService.listOptionalFilePaths(context);
  }

  /**
   * The slot texts of the optional option-package files (`GoClientOptionsService`).
   *
   * @param context - the SDK.
   * @returns the text of each slot by name.
   */
  buildOptionalSlots(context: IGoSdkContext): ReadonlyMap<string, string> {
    return this.goClientOptionsService.buildOptionalSlots(context);
  }

  /**
   * The `Client` struct, `DefaultClientOptions` and `NewClient` (H:client.go:16-73@8dd4897). On v1
   * the services are pointers and `NewClient` returns `*Client` (O:client.go:19-108@f279718,
   * K:client.go:17-64@4b86a0d); the rest is the same text. `options.client_name` renames the struct
   * and the constructor, `New<Name>` (task 460); the docs then name them, as each opens with its
   * subject's name (no pin shows a renamed client, so their wording is UNCONFIRMED).
   */
  private buildClientSlot(context: IGoSdkContext): string {
    const { namingContext } = context;
    const pointer = this.toPointerPrefix(context);
    const { client } = context.model;
    const clientName = resolveGoClientName(context.model.goTarget);
    const prefix = client.environmentVariablePrefix;
    const resources = listWrittenChildResources(context.model.resources);
    const environmentVariables = [
      ...client.options.flatMap(({ environmentVariable }) =>
        environmentVariable === null ? [] : [environmentVariable],
      ),
      `${prefix}_BASE_URL`,
    ];
    return this.joinLines([
      ...this.goSourceService.wrapComment(
        `${clientName} creates a struct with services and top level methods that help with interacting with the ${context.packageName} API. You should not instantiate this client directly, and instead use the [New${clientName}] method instead.`,
        '',
      ),
      `type ${clientName} struct {`,
      ...this.goSourceService.alignColumns(
        [
          [goOptionsMemberName, '[]option.RequestOption'],
          ...resources.map((resource) => this.toClientFieldRow(resource, context)),
        ],
        '\t',
      ),
      '}',
      '',
      ...this.goSourceService.wrapComment(
        `DefaultClientOptions read from the environment (${environmentVariables.join(', ')}). This should be used to initialize new clients.`,
        '',
      ),
      'func DefaultClientOptions() []option.RequestOption {',
      `\tdefaults := []option.RequestOption{${this.buildDefaultOptions(context).join(', ')}}`,
      ...this.buildEnvironmentReads(context),
      '\treturn defaults',
      '}',
      '',
      ...this.goSourceService.wrapComment(
        `New${clientName} generates a new client with the default option read from the environment (${environmentVariables.join(', ')}). The option passed in as arguments are applied after these default arguments, and all option will be passed down to the services and requests that this client makes.`,
        '',
      ),
      `func New${clientName}(opts ...option.RequestOption) (r ${pointer}${clientName}) {`,
      '\topts = append(DefaultClientOptions(), opts...)',
      '',
      `\tr = ${pointer === '' ? '' : '&'}${clientName}{${goOptionsMemberName}: opts}`,
      '',
      ...resources.map(
        (resource) =>
          `\tr.${this.toClientFieldName(resource, context)} = ${this.goNamingService.toServiceConstructorName(resource.resourcePath, namingContext)}(opts...)`,
      ),
      ...(resources.length === 0 ? [] : ['']),
      '\treturn',
      '}',
    ]);
  }

  /**
   * The options `DefaultClientOptions` starts from: the HTTP client, the default request timeout when the
   * edition or the config turns it on (F20 acceptance 4), then the first environment.
   */
  private buildDefaultOptions(context: IGoSdkContext): string[] {
    const { environments } = context.model.client;
    const [firstEnvironment] = environments;
    return [
      'option.WithHTTPClient(defaultHTTPClient())',
      ...(context.model.goTarget?.defaultRequestTimeout === true
        ? ['requestconfig.WithDefaultRequestTimeout()']
        : []),
      ...(firstEnvironment === undefined
        ? []
        : [
            `option.${this.goNamingService.toEnvironmentFunctionName(firstEnvironment, context.namingContext)}()`,
          ]),
    ];
  }

  /** One resource's field of `Client`: its name, then its service, by value on v2 and by pointer on v1. */
  private toClientFieldRow(resource: IGoWrittenResource, context: IGoSdkContext): string[] {
    return [
      this.toClientFieldName(resource, context),
      `${this.toPointerPrefix(context)}${this.goNamingService.toServiceName(resource.resourcePath, context.namingContext)}`,
    ];
  }

  /**
   * Names a resource's field of `Client`, the one name `Client`'s struct, `NewClient` and the
   * name-clash check share.
   *
   * @param resource - a written top-level resource.
   * @param context - the SDK, whose naming decides the name.
   * @returns the exported field name.
   */
  toClientFieldName(
    resource: IGoWrittenResource,
    context: Pick<IGoSdkContext, 'namingContext'>,
  ): string {
    return this.goNamingService.toExportedName(resource.name, context.namingContext);
  }

  /** `*` on v1, which holds the client and its services by pointer (O:client.go:21,77@f279718); `''` on v2. */
  private toPointerPrefix(context: IGoSdkContext): string {
    return context.namingContext.surface === GoSurface.v1 ? '*' : '';
  }

  /** The environment reads of `DefaultClientOptions`: the base URL, each option, the custom headers. */
  private buildEnvironmentReads(context: IGoSdkContext): string[] {
    const {
      model: { client },
      namingContext,
    } = context;
    const prefix = client.environmentVariablePrefix;
    const reads = [
      { variable: `${prefix}_BASE_URL`, functionName: 'WithBaseURL' },
      ...client.options.flatMap((option) =>
        option.environmentVariable === null
          ? []
          : [
              {
                variable: option.environmentVariable,
                functionName: this.goNamingService.toOptionFunctionName(option, namingContext),
              },
            ],
      ),
    ];
    return [
      ...reads.flatMap(({ variable, functionName }) => [
        `\tif o, ok := os.LookupEnv(${toGoStringLiteral(variable)}); ok {`,
        `\t\tdefaults = append(defaults, option.${functionName}(o))`,
        '\t}',
      ]),
      `\tif o, ok := os.LookupEnv(${toGoStringLiteral(`${prefix}_CUSTOM_HEADERS`)}); ok {`,
      '\t\tfor _, line := range strings.Split(o, "\\n") {',
      '\t\t\tcolon := strings.Index(line, ":")',
      '\t\t\tif colon >= 0 {',
      '\t\t\t\tdefaults = append(defaults, option.WithHeader(strings.TrimSpace(line[:colon]), strings.TrimSpace(line[colon+1:])))',
      '\t\t\t}',
      '\t\t}',
      '\t}',
    ];
  }

  /** Joins lines with LF, no final newline: a slot's text replaces one whole line. */
  private joinLines(lines: readonly string[]): string {
    return lines.join('\n');
  }
}
