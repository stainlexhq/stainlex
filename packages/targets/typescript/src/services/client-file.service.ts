import {
  BrowserState,
  type ICasingModel,
  type IClientModel,
  type IClientOptionModel,
  type ISdkModel,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import type { IOutputFile } from '@stainlex/writer-kit';

import { apiErrorClassNames } from '../constants/api-error-class-names.constant.js';
import { isClientCredentialsScheme } from '../constants/client-credentials-scheme.constant.js';
import { toClientBaseClassName } from '../constants/runtime-placeholders.constant.js';
import { ClientBaseSlot } from '../enums/client-base-slot.enum.js';
import { TypeScriptDeclarationKind } from '../enums/typescript-declaration-kind.enum.js';
import type { IClientBaseSlotFill } from '../interfaces/i-client-base-slot-fill.js';
import type { IClientBaseSlotWriter } from '../interfaces/i-client-base-slot-writer.js';
import type { ITypeScriptDeclaration } from '../interfaces/i-typescript-declaration.js';
import type { ITypeScriptImport } from '../interfaces/i-typescript-import.js';
import type { ITypeScriptMember } from '../interfaces/i-typescript-member.js';
import type { ITypeScriptSourceFile } from '../interfaces/i-typescript-source-file.js';
import type { ClientClassService } from './client-class.service.js';
import type { ResourceFileService } from './resource-file.service.js';
import type { SourceFileRendererService } from './source-file-renderer.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/**
 * The constructor option a `dangerous_allow` client takes to be built in a browser-like environment
 * (F21, M2c task 117).
 */
const browserOptInMember: ITypeScriptMember = {
  docComment:
    'Lets the client be constructed in a browser-like environment, where every user of the page\ncan read the credentials it sends. Set it only when you accept that risk.\n\n@default false',
  code: 'dangerouslyAllowBrowser?: boolean | undefined;',
};

/** The generated client file. */
const clientFilePath = 'src/client.ts';

/**
 * A module of the SDK runtime. The client base template imports every runtime binding the client
 * and its own methods use, except the upload and stream ones (`methodModuleSpecifiers`), so the
 * client's imports never name one a second time.
 */
const runtimeModuleSpecifierPattern = /^\.\/(core|internal)\//;

/**
 * The runtime modules a `$client` method may import from that the client base template does not
 * already import those bindings from: `Uploadable` and `multipartFormRequestOptions` (F15), and
 * `Stream` and `JSONLDecoder` (F14). Their imports are kept beside the template's; a second import
 * of `./internal/uploads` names other bindings than the template's, so none is declared twice.
 */
const methodModuleSpecifiers: readonly string[] = [
  './core/uploads',
  './internal/uploads',
  './core/streaming',
  './internal/decoders/jsonl',
];

/**
 * Builds `src/client.ts`, the filled client base followed by the client class, and `src/index.ts`,
 * the package's entry point, in the reference SDK's layout; and fills the client base template's
 * slots for the client's imports, its `environments` map and its options (D71).
 *
 * @remarks
 * The request machinery lives in the client base template, `runtime/src/client-base.ts`, so the
 * client file only supplies what differs per SDK.
 */
export class ClientFileService implements IClientBaseSlotWriter {
  /**
   * @param typeScriptNamingService - cases option names.
   * @param clientClassService - builds the client class itself, and writes option types.
   * @param sourceFileRendererService - describes and renders the import statements and declarations.
   * @param resourceFileService - imports the types the client's own methods use.
   */
  constructor(
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly clientClassService: ClientClassService,
    private readonly sourceFileRendererService: SourceFileRendererService,
    private readonly resourceFileService: ResourceFileService,
  ) {}

  /** {@inheritDoc IClientBaseSlotWriter.listSlotFills} */
  listSlotFills(model: ISdkModel): readonly IClientBaseSlotFill[] {
    const { client } = model;
    const pagedCode = model.paginationSchemes.length > 0 ? null : '';
    return [
      { slot: ClientBaseSlot.clientImports, code: this.renderClientImports(model) },
      { slot: ClientBaseSlot.paginationImport, code: pagedCode },
      { slot: ClientBaseSlot.listMethods, code: pagedCode },
      {
        slot: ClientBaseSlot.environments,
        code:
          client.environments.length <= 1
            ? ''
            : this.renderDeclarations([
                this.buildEnvironmentsDeclaration(client),
                this.buildDeclaration(TypeScriptDeclarationKind.typeAlias, 'Environment', {
                  initializer: 'keyof typeof environments',
                }),
              ]),
      },
      {
        slot: ClientBaseSlot.maxRetriesDoc,
        code: this.sourceFileRendererService
          .renderDocComment(
            `How many times a request is retried after a transient failure: a lost connection, a\ntimeout, or a 408, 409, 429 or 5xx response.\n\n@default ${client.retryPolicy.maxRetries}`,
          )
          .trimEnd(),
      },
      {
        slot: ClientBaseSlot.clientOptions,
        code: this.buildClientOptionsMembers(client, model.casing)
          .map(
            ({ docComment, code }) =>
              `${this.sourceFileRendererService.renderDocComment(docComment)}${code}`,
          )
          .join('\n\n'),
      },
    ];
  }

  /**
   * Builds the client file.
   *
   * @param model - the SDK model.
   * @param clientBase - the filled client base, from `ClientBaseTemplateService.buildClientBase`.
   * @param clientNamespace - the resource assignments and the namespace merged with the class, from
   *   `ClientNamespaceService.renderClientNamespace`, which AN places after the class
   *   (`client.ts:1079-1321`).
   * @returns `src/client.ts`, unformatted: the client base, then, under `enable_treeshaking`, the client
   *   class that extends it, then the client namespace.
   */
  buildClientFile(model: ISdkModel, clientBase: string, clientNamespace: string): IOutputFile {
    // Without tree shaking the client base is the client class itself, its members filled in
    // (`ClientBaseSlot.clientMembers`, H-M7 13).
    const clientClass = model.client.isTreeShakable
      ? `${this.renderDeclarations([this.clientClassService.buildClientClassDeclaration(model)])}\n\n`
      : '';
    return {
      path: clientFilePath,
      content: `${clientBase}\n${clientClass}${clientNamespace}\n`,
    };
  }

  /**
   * Builds the client class alone, for the SDKJSON declarations of the client's own methods (M20 task
   * 1570): the declaration `buildClientFile` writes, without the client base around it.
   *
   * @param model - the SDK model.
   * @returns the class, at the client file's path.
   */
  buildClientClassFile(model: ISdkModel): ITypeScriptSourceFile {
    return {
      path: clientFilePath,
      imports: [],
      declarations: [this.clientClassService.buildClientClassDeclaration(model)],
    };
  }

  /**
   * Builds the entry point, which re-exports the client and, under `enable_treeshaking`, its base
   * class, `APIPromise`, the error
   * classes, and `toFile` with the `Uploadable` type (F15, AN `src/index.ts`; the conformance driver
   * reads `toFile` from the module a CommonJS `import()` gives), and exports the `constants.package`
   * values (F7).
   *
   * @param model - the SDK model.
   * @returns the source file at `src/index.ts`.
   */
  buildIndexFile(model: ISdkModel): ITypeScriptSourceFile {
    const { className } = model.client;
    const reExports = [
      this.sourceFileRendererService.buildNamedImport('./client', [`${className} as default`]),
      this.sourceFileRendererService.buildNamedImport('./core/api-promise', ['APIPromise']),
      ...(model.paginationSchemes.length > 0
        ? [this.sourceFileRendererService.buildNamedImport('./core/pagination', ['PagePromise'])]
        : []),
      this.sourceFileRendererService.buildNamedImport('./client', [
        className,
        ...(model.client.isTreeShakable ? [toClientBaseClassName(model.client)] : []),
        'type ClientOptions',
      ]),
      this.sourceFileRendererService.buildNamedImport('./core/error', [
        `${className}Error`,
        ...apiErrorClassNames,
      ]),
      this.sourceFileRendererService.buildNamedImport('./core/uploads', [
        'type Uploadable',
        'toFile',
      ]),
    ];
    return {
      path: 'src/index.ts',
      imports: reExports.map((statement) => ({ ...statement, isReExport: true })),
      declarations: model.packageConstants.map(({ name, value }) =>
        this.buildDeclaration(TypeScriptDeclarationKind.constant, name, {
          isExported: true,
          initializer: JSON.stringify(value),
        }),
      ),
    };
  }

  /**
   * Writes the client's own imports, after the template's: the resources, the request options and,
   * with a pagination scheme, the page classes, as the namespaces the client's namespace aliases
   * through (`ClientNamespaceService`), `toBase64` when a basic
   * scheme encodes its credentials, the platform detection (`buildDetectPlatformImports`),
   * `ClientCredentialsTokenManager` when an OAuth2 scheme has a
   * token URL (protocol task 45), and the types the client's own methods use.
   */
  private renderClientImports(model: ISdkModel): string {
    const isBase64Written = model.client.securitySchemes.some(
      ({ kind, isBase64Disabled }) => kind === SecuritySchemeKind.basic && !isBase64Disabled,
    );
    const isTokenManagerUsed = model.client.securitySchemes.some(isClientCredentialsScheme);
    const imports: ITypeScriptImport[] = [
      this.sourceFileRendererService.buildNamespaceImport('./resources/index', 'API'),
      this.sourceFileRendererService.buildNamespaceImport('./internal/request-options', 'Opts'),
      // The page classes' file re-exports the page machinery, so the namespace has `AbstractPage` for
      // the client base's `requestAPIList`. An SDK with no pagination has neither (H-M7 11).
      ...(model.paginationSchemes.length > 0
        ? [this.sourceFileRendererService.buildNamespaceImport('./pagination', 'Pagination')]
        : []),
      ...(isBase64Written
        ? [this.sourceFileRendererService.buildNamedImport('./internal/utils/base64', ['toBase64'])]
        : []),
      ...this.buildDetectPlatformImports(model.client),
      ...(isTokenManagerUsed
        ? [
            this.sourceFileRendererService.buildNamedImport('./internal/oauth', [
              'ClientCredentialsTokenManager',
            ]),
          ]
        : []),
      ...this.resourceFileService
        .buildClientMethodImports(model)
        .filter(
          ({ moduleSpecifier }) =>
            !runtimeModuleSpecifierPattern.test(moduleSpecifier) ||
            methodModuleSpecifiers.includes(moduleSpecifier),
        ),
    ];
    return this.sourceFileRendererService
      .render({ path: clientFilePath, imports, declarations: [] })
      .content.trimEnd();
  }

  /**
   * Imports from `./internal/detect-platform`, in one statement: `getPlatformHeaders` unless
   * `omit_stainless_headers` drops the platform headers (F18 contract 10), and `isRunningInBrowser`
   * when the browser guard or the browser headers read it (F21, M2c task 117). Nothing when neither
   * is used, so no import goes unread.
   */
  private buildDetectPlatformImports(client: IClientModel): ITypeScriptImport[] {
    const names = [
      ...(client.isStainlessHeadersOmitted ? [] : ['getPlatformHeaders']),
      ...(client.browser.state === BrowserState.allow && client.browser.headers.length === 0
        ? []
        : ['isRunningInBrowser']),
    ];
    return names.length === 0
      ? []
      : [this.sourceFileRendererService.buildNamedImport('./internal/detect-platform', names)];
  }

  /** Renders declarations as whole lines, with no trailing newline, as a block fill is written. */
  private renderDeclarations(declarations: readonly ITypeScriptDeclaration[]): string {
    return this.sourceFileRendererService
      .render({ path: clientFilePath, imports: [], declarations })
      .content.trimEnd();
  }

  /**
   * Declares the `environments` map, from environment name to base URL, in config order.
   */
  private buildEnvironmentsDeclaration(client: IClientModel): ITypeScriptDeclaration {
    const entries = client.environments.map(
      (environment) =>
        `${this.typeScriptNamingService.toPropertyKey(environment.name)}: ${JSON.stringify(environment.baseUrl)},`,
    );
    return this.buildDeclaration(TypeScriptDeclarationKind.constant, 'environments', {
      initializer: `{\n${entries.join('\n')}\n}`,
    });
  }

  /**
   * Declares the constructor options that differ per SDK: one per config option, then the
   * environment and the base URL, then `dangerouslyAllowBrowser` under `dangerous_allow` (F21, M2c
   * task 117; the reference SDK declares it after `defaultQuery`, so its place here is UNCONFIRMED).
   * The template declares the options every client has after them.
   * With no environments there is no `environment` option, and the base URL is required at
   * construction (ruling M2-Q13). With one there is no `environment` option either: the base URL
   * overrides the one environment's, as H `src/client.ts:131-134`, I and G write it (H-M7 10).
   */
  private buildClientOptionsMembers(
    client: IClientModel,
    casing: ICasingModel,
  ): ITypeScriptMember[] {
    const baseUrlDefault = `Defaults to process.env['${client.environmentVariablePrefix}_BASE_URL'].`;
    const environmentList = client.environments
      .map((environment) => `- \`${environment.name}\`: \`${environment.baseUrl}\``)
      .join('\n');
    const urlMembers: ITypeScriptMember[] =
      client.environments.length === 0
        ? [
            {
              docComment: `The base URL requests are sent to. It is required, because the API has no named environments.\n\n${baseUrlDefault}`,
              code: 'baseURL?: string | null | undefined;',
            },
          ]
        : client.environments.length === 1
          ? [
              {
                docComment: `Override the default base URL for the API.\n\n${baseUrlDefault}`,
                code: 'baseURL?: string | null | undefined;',
              },
            ]
          : [
              {
                docComment: `Which named environment to send requests to. The first is the default:\n${environmentList}`,
                code: 'environment?: Environment | undefined;',
              },
              {
                docComment: `A base URL to use instead of the environment's. It cannot be combined with \`environment\`.\n\n${baseUrlDefault}`,
                code: 'baseURL?: string | null | undefined;',
              },
            ];
    return [
      ...client.options.map((option) => this.buildOptionMember(option, casing)),
      ...urlMembers,
      ...(client.browser.state === BrowserState.dangerousAllow ? [browserOptInMember] : []),
    ];
  }

  /**
   * Declares one config option, documented by its `description` and then the environment variable
   * it defaults to, as the reference SDK documents `baseURL` (AN-M2a row 10). Every option is
   * optional here, because a missing value is reported by the constructor, naming its environment
   * variable.
   */
  private buildOptionMember(option: IClientOptionModel, casing: ICasingModel): ITypeScriptMember {
    const name = this.typeScriptNamingService.toCamelCase(option.name, casing);
    const type = this.clientClassService.renderOptionFieldType(option);
    const docParagraphs = [
      ...(option.description === null ? [] : [option.description]),
      ...(option.environmentVariable === null
        ? []
        : [`Defaults to process.env['${option.environmentVariable}'].`]),
    ];
    return {
      docComment: docParagraphs.length === 0 ? null : docParagraphs.join('\n\n'),
      code: `${name}?: ${type} | undefined;`,
    };
  }

  /**
   * Builds a declaration of a construct, filling the fields it does not use.
   */
  private buildDeclaration(
    kind: TypeScriptDeclarationKind,
    name: string,
    parts: Partial<ITypeScriptDeclaration>,
  ): ITypeScriptDeclaration {
    return {
      kind,
      name,
      isExported: false,
      docComment: null,
      heritage: null,
      members: [],
      initializer: null,
      ...parts,
    };
  }
}
