import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type ICasingModel,
  type IMethodModel,
  type ISdkModel,
  type IWebhookUnwrapMethodModel,
  type IWebSocketMethodModel,
  isPositionalArgument,
} from '@stainlex/sdk-model';
import {
  ConformanceCallShape,
  type IConformanceDriver,
  type IConformanceMethodName,
  type IConformanceNameMap,
  type IConformanceWebSocketEntry,
  type IOutputFile,
  type IToolCommand,
  singleConformanceBuildVariants,
  singleConformanceRunVariants,
  ToolchainKind,
} from '@stainlex/writer-kit';

import {
  builtInClientOptionNames,
  builtInRequestOptionNames,
} from '../constants/conformance-option-names.constant.js';
import { listParamsLocations } from '../constants/params-argument.constant.js';
import { sdkWebhookDependencies } from '../constants/sdk-webhook-dependencies.constant.js';
import { sdkWebSocketDependencies } from '../constants/sdk-web-socket-dependencies.constant.js';
import {
  browserWebSocketFileName,
  nodeWebSocketFileName,
} from '../constants/resource-file-paths.constant.js';
import {
  typescriptCompilerCommand,
  typescriptTarget,
} from '../constants/typescript-target.constant.js';
import {
  findWrittenWebSocketMethod,
  isBrowserWebSocketWritten,
} from '../constants/web-socket-method.constant.js';
import { listWrittenWebhookMethods } from '../constants/webhook-method.constant.js';
import type { IBuildPackageJson } from '../interfaces/i-build-package-json.js';
import type { IDriverTsconfig } from '../interfaces/i-driver-tsconfig.js';
import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import type { MemberExclusionService } from './member-exclusion.service.js';
import { readConformanceTemplate } from './read-conformance-template.function.js';
import type { ResourceLayoutService } from './resource-layout.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** `conformance/src/`, the driver template, resolved the same way from `src/services/` and `dist/services/`. */
const defaultTemplateDirectory = fileURLToPath(new URL('../../conformance/src/', import.meta.url));

/** The SDK source folder a WebSocket entry's module path is relative to, stripped from the file path. */
const sdkSourcePrefixPattern = /^src\//;

/** The source extension a WebSocket entry's module path drops, as an import path does. */
const sourceExtensionPattern = /\.ts$/;

/** The driver's tsconfig, relative to the fixture root. */
const driverTsconfigPath = 'conformance/tsconfig.json';

/** The type package the driver's `node:` imports, `process` and `__dirname` need. */
const nodeTypesPackage = '@types/node';

/**
 * The folder under the fixture root that the TypeScript SDK is written to
 * (`IConformanceDriver.sdkDirectoryName`). The template's `build/sdk/` is where `tsc` emits it.
 */
const typescriptSdkDirectoryName = 'sdk';

/**
 * The driver's tsconfig: the SDK's own options, emitting the driver and the SDK together to
 * `build/`. `module` and `moduleResolution` are stated here rather than inherited, because the
 * driver's `__dirname` and its extensionless `await import(<root>/build/sdk/src/index)` need the
 * CommonJS emit whatever the SDK's tsconfig says.
 */
const driverTsconfig: IDriverTsconfig = {
  extends: `../${typescriptSdkDirectoryName}/tsconfig.json`,
  compilerOptions: {
    noEmit: false,
    outDir: '../build',
    rootDir: '..',
    module: 'commonjs',
    moduleResolution: 'node',
    declaration: false,
    declarationMap: false,
    sourceMap: false,
  },
  include: ['./src/**/*.ts', `../${typescriptSdkDirectoryName}/src/**/*.ts`],
};

/**
 * `build/package.json`: marks the compiled driver and SDK as CommonJS, because the nearest
 * package.json above the fixture (`packages/conformance`) is ESM.
 */
const buildPackageJson: IBuildPackageJson = { type: 'commonjs' };

/**
 * The TypeScript target's conformance driver (F20, D69): the files that run a scenario's calls through
 * one generated TypeScript SDK, and the commands that compile and run them.
 *
 * @remarks
 * - The name map (`conformance/name-map.json`) maps a scenario's neutral names (D77) to the SDK's own,
 *   with the writer's own services, never by re-casing: methods are those the writer writes, at the
 *   property paths `ResourceLayoutService` lays out, from the SDK model `MemberExclusionService`
 *   leaves (an excluded parameter is no argument); option names come from `TypeScriptNamingService`
 *   and the built-in tables (`conformance-option-names.constant.ts`).
 * - The driver's source is the template under this package's `conformance/src/`: every `.ts` file
 *   apart from its specs and `mirrored-types/`, so a file added to the template ships without a
 *   change here.
 * - Every file is LF only and the list is sorted by path, so the output is the same bytes on every
 *   platform and run (P3).
 */
export class TypeScriptConformanceDriver implements IConformanceDriver {
  readonly target = typescriptTarget;

  /** {@inheritDoc IConformanceDriver.sdkDirectoryName} */
  readonly sdkDirectoryName = typescriptSdkDirectoryName;

  /** {@inheritDoc IConformanceDriver.runVariants} */
  readonly runVariants = singleConformanceRunVariants;

  /** {@inheritDoc IConformanceDriver.buildVariants} */
  readonly buildVariants = singleConformanceBuildVariants;

  /**
   * {@inheritDoc IConformanceDriver.installedPackageNames}
   *
   * @remarks
   * The packages a WebSocket or webhook SDK imports (`ws`, `@types/ws`, `standardwebhooks`), named
   * by the constants their `package.json` entries come from.
   */
  readonly installedPackageNames = [
    ...Object.keys(sdkWebSocketDependencies),
    ...Object.keys(sdkWebhookDependencies),
  ];

  /**
   * @param typeScriptNamingService - cases method and option names as the writer does.
   * @param resourceLayoutService - lists the written resources and methods, and their property paths.
   * @param memberExclusionService - omits the members the writer omits.
   * @param templateDirectory - the driver template; this package's `conformance/src/` by default.
   */
  constructor(
    private readonly typeScriptNamingService: TypeScriptNamingService,
    private readonly resourceLayoutService: ResourceLayoutService,
    private readonly memberExclusionService: MemberExclusionService,
    private readonly templateDirectory: string = defaultTemplateDirectory,
  ) {}

  /**
   * Builds the name map of one SDK.
   *
   * @param sdkModel - the SDK model of the fixture's SDK.
   * @returns the client options (the model's options in model order, then the built-ins; a model
   *   option wins over a built-in of the same neutral name, which is then left out), the
   *   request options, and one entry per written method: the resources depth first in config
   *   order, each with its HTTP methods (`request`), then its webhook-unwrap methods
   *   (`webhookUnwrap`), then its WebSocket class (`webSocket`); then the client-level methods.
   */
  buildNameMap(sdkModel: ISdkModel): IConformanceNameMap {
    const model = this.memberExclusionService.omitExcludedMembers(sdkModel);
    const { casing } = model;
    const { resourceLayoutService } = this;
    const modelOptionNames = new Set(model.client.options.map(({ name }) => name));
    return {
      clientOptions: [
        ...model.client.options.map((option) => ({
          neutral: option.name,
          target: this.typeScriptNamingService.toOptionName(option, casing),
        })),
        ...builtInClientOptionNames.filter(({ neutral }) => !modelOptionNames.has(neutral)),
      ],
      requestOptions: [...builtInRequestOptionNames],
      methods: [
        ...resourceLayoutService
          .listWrittenResources(model)
          .flatMap((location) => this.listResourceEntries(location, model)),
        ...resourceLayoutService
          .listWrittenMethods(model.client.methods)
          .map((method) => this.toMethodName(method, [], [], casing)),
      ],
    };
  }

  /**
   * {@inheritDoc IConformanceDriver.prepareCommands}
   *
   * @remarks
   * One command, `tsc -p conformance/tsconfig.json`, with `@types/node` made to resolve from stainlex's own
   * installation, so a fixture root anywhere, with no `node_modules` above it, still compiles. The
   * written tsconfig cannot hold that absolute path (P3), so the type root is given on the command
   * line instead, with `types` narrowed to `node`.
   */
  prepareCommands(resolveInstalledPath: (specifier: string) => string): readonly IToolCommand[] {
    const compileCommand: IToolCommand = {
      command: typescriptCompilerCommand,
      toolchain: ToolchainKind.nodePackage,
      args: [
        '-p',
        driverTsconfigPath,
        '--typeRoots',
        dirname(resolveInstalledPath(nodeTypesPackage)),
        '--types',
        'node',
      ],
    };
    return [compileCommand];
  }

  /** {@inheritDoc IConformanceDriver.files} */
  files(model: ISdkModel): readonly IOutputFile[] {
    return [
      { path: 'build/package.json', content: this.toJson(buildPackageJson) },
      { path: 'conformance/name-map.json', content: this.toJson(this.buildNameMap(model)) },
      { path: driverTsconfigPath, content: this.toJson(driverTsconfig) },
      ...this.listTemplateFiles(),
    ].sort((first, second) => (first.path < second.path ? -1 : 1));
  }

  /**
   * Lists the driver template's shipped files, which the MCP driver's template builds on (M9 task 762).
   *
   * @returns the files at `conformance/src/<path inside the template>`, LF only.
   */
  listTemplateFiles(): readonly IOutputFile[] {
    return readConformanceTemplate(this.templateDirectory, 'conformance/src');
  }

  /** {@inheritDoc IConformanceDriver.runCommand} */
  runCommand(directory: string): IToolCommand {
    return {
      command: join(directory, 'build', 'conformance', 'src', 'driver.js'),
      toolchain: ToolchainKind.nodePackage,
      args: [],
    };
  }

  /**
   * Lists one written resource's name-map entries (M2b task 66).
   *
   * @param location - the resource, its names, property path, class name and file.
   * @param model - the SDK model, for its casing and its client's security schemes.
   * @returns its HTTP methods, its webhook-unwrap methods, then its WebSocket class, each only when
   *   TypeScript writes it.
   */
  private listResourceEntries(
    location: IResourceLocation,
    model: ISdkModel,
  ): IConformanceMethodName[] {
    const { casing } = model;
    const { resource, names, propertyPath } = location;
    const webSocketMethod = findWrittenWebSocketMethod(resource);
    return [
      ...this.resourceLayoutService
        .listWrittenMethods(resource.methods)
        .map((method) => this.toMethodName(method, names, propertyPath, casing)),
      ...listWrittenWebhookMethods(resource).map((method) =>
        this.toWebhookEntry(method, location, casing),
      ),
      ...(webSocketMethod === null
        ? []
        : [this.toWebSocketEntry(webSocketMethod, location, model)]),
    ];
  }

  /**
   * Maps one written webhook-unwrap method to its name-map entry (F17; OD-33, OD-34).
   *
   * @param method - the method.
   * @param location - its resource.
   * @param casing - the SDK model's casing.
   * @returns the entry: `body` positional, then a params object `{ headers, secret }` exactly when the
   *   method verifies (it has a key), and never the request options.
   */
  private toWebhookEntry(
    method: IWebhookUnwrapMethodModel,
    location: IResourceLocation,
    casing: ICasingModel,
  ): IConformanceMethodName {
    return {
      neutral: [...location.names, method.name].join('.'),
      memberPath: [
        ...location.propertyPath,
        this.typeScriptNamingService.toCamelCase(method.name, casing),
      ],
      positionalArguments: ['body'],
      hasParamsArgument: method.key !== null,
      callShape: ConformanceCallShape.webhookUnwrap,
      hasRequestOptionsArgument: false,
      webSocketEntry: null,
      browserWebSocketEntry: null,
    };
  }

  /**
   * Maps one resource's written websocket method to its name-map entry (F14): the Node class the
   * driver imports by default, `<Resource>WS` in `ws.ts`, and the browser class, `<Resource>WebSocket`
   * in `websocket.ts`, exactly when the writer writes it (`isBrowserWebSocketWritten`, task 78).
   *
   * @param method - the websocket method.
   * @param location - its resource.
   * @param model - the SDK model, for its casing and its client's security schemes.
   * @returns the entry, with each class's module path below `src/` and its name, as the writer writes
   *   them (`ResourceLayoutService.toWebSocketFilePath`, `TypeScriptNamingService.toWebSocketNames`).
   */
  private toWebSocketEntry(
    method: IWebSocketMethodModel,
    location: IResourceLocation,
    model: ISdkModel,
  ): IConformanceMethodName {
    const { nodeClassName, browserClassName } = this.typeScriptNamingService.toWebSocketNames(
      location.className,
      method,
      model.casing,
    );
    return {
      neutral: [...location.names, method.name].join('.'),
      memberPath: [
        ...location.propertyPath,
        this.typeScriptNamingService.toCamelCase(method.name, model.casing),
      ],
      positionalArguments: [],
      hasParamsArgument: false,
      callShape: ConformanceCallShape.webSocket,
      hasRequestOptionsArgument: false,
      webSocketEntry: this.toWebSocketClassEntry(location, nodeWebSocketFileName, nodeClassName),
      browserWebSocketEntry: isBrowserWebSocketWritten(model.client)
        ? this.toWebSocketClassEntry(location, browserWebSocketFileName, browserClassName)
        : null,
    };
  }

  /**
   * Says where one WebSocket class lives.
   *
   * @param location - its resource.
   * @param fileName - its file's name, `ws.ts` or `websocket.ts`.
   * @param className - the class's name.
   * @returns the class's module path below `src/`, without extension, and its name.
   */
  private toWebSocketClassEntry(
    location: IResourceLocation,
    fileName: string,
    className: string,
  ): IConformanceWebSocketEntry {
    return {
      modulePath: this.resourceLayoutService
        .toWebSocketFilePath(location, fileName)
        .replace(sdkSourcePrefixPattern, '')
        .replace(sourceExtensionPattern, ''),
      className,
    };
  }

  /**
   * Maps one written method to its name map entry.
   *
   * @param method - the method.
   * @param names - the snake_case resource names down to its resource; none for a client method.
   * @param propertyPath - the client properties that reach its resource; none for a client method.
   * @param casing - the SDK model's casing.
   * @returns the entry, shape `request` with the request options last: positional arguments as
   *   `ResourceMethodService` writes them, and a params argument exactly when `listParamsLocations`
   *   finds one, the test `resolveParamsArgument` makes.
   */
  private toMethodName(
    method: IMethodModel,
    names: readonly string[],
    propertyPath: readonly string[],
    casing: ICasingModel,
  ): IConformanceMethodName {
    return {
      neutral: [...names, method.name].join('.'),
      memberPath: [...propertyPath, this.typeScriptNamingService.toCamelCase(method.name, casing)],
      positionalArguments: method.parameters
        .filter(isPositionalArgument)
        .map(({ wireName }) => wireName),
      hasParamsArgument:
        listParamsLocations(method.parameters, method.paramsComposedModels).length > 0,
      callShape: ConformanceCallShape.request,
      hasRequestOptionsArgument: true,
      webSocketEntry: null,
      browserWebSocketEntry: null,
    };
  }

  /**
   * Writes a value as two-space JSON with a final newline.
   *
   * @param value - the value.
   * @returns the JSON text.
   */
  private toJson(value: IConformanceNameMap | IDriverTsconfig | IBuildPackageJson): string {
    return `${JSON.stringify(value, null, 2)}\n`;
  }
}
