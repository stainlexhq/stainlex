import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type IMethodModel,
  type ISdkModel,
  ParameterLocation,
  RequestEncoding,
} from '@stainlex/sdk-model';
import {
  ConformanceCallShape,
  type IConformanceDriver,
  type IConformancePythonEnvironment,
  type IOutputFile,
  type IToolCommand,
  type IToolEnvironmentVariable,
  type IWrittenResource,
  singleConformanceBuildVariants,
  ToolchainKind,
} from '@stainlex/writer-kit';

import {
  builtInClientOptionNames,
  builtInRequestOptionNames,
  environmentClientOptionName,
  idempotencyKeyRequestOptionName,
} from '../constants/conformance-option-names.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import {
  defaultPythonRuntimeLeg,
  lockedPydanticMajor,
  pydanticMajorRequirements,
} from '../constants/python-runtime-leg.constant.js';
import {
  listWrittenWebhookMethods,
  webhookUnwrapArgumentNames,
} from '../constants/webhook-method.constant.js';
import type { IPythonConformanceMethodName } from '../interfaces/i-python-conformance-method-name.js';
import type { IPythonConformanceNameMap } from '../interfaces/i-python-conformance-name-map.js';
import type { IPythonEnvironmentFile } from '../interfaces/i-python-environment-file.js';
import type { IPythonRuntimeLeg } from '../interfaces/i-python-runtime-leg.js';
import type { ClientEnvironmentService } from './client-environment.service.js';
import type { PythonLayoutService } from './python-layout.service.js';

/** This package's `conformance/` folder, which holds the driver scripts, from `src/services/` or `dist/services/`. */
const scriptDirectory = fileURLToPath(new URL('../../conformance/', import.meta.url));

/**
 * The driver's scripts, sorted: the entry point, the async modes, what both variants share, and the
 * sync modes. The entry point imports the others from its own folder.
 */
const driverScriptNames: readonly string[] = [
  'driver.py',
  'driver_async.py',
  'driver_support.py',
  'driver_sync.py',
];

/**
 * The repository root, from `src/services/` or `dist/services/`: where `.cache/uv-python`,
 * `.cache/wheelhouse` and `tools/seeds/python-environment.json` are. In the installed package it is
 * the bundle's `dist/tree/`, which holds neither.
 */
const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The seeded-interpreter uv variables, relative to the repository root (`IPythonEnvironmentFile`). */
const pythonEnvironmentFilePath = join('tools', 'seeds', 'python-environment.json');

/** The seeded wheelhouse, relative to the repository root (M5 task 426). */
const seededWheelhousePath = join('.cache', 'wheelhouse');

/**
 * The folder under the fixture root that the Python SDK is written to
 * (`IConformanceDriver.sdkDirectoryName`); the prepare commands install it into the venv.
 */
const pythonSdkDirectoryName = 'sdk';

/** Where the driver scripts go, relative to the fixture root. */
const driverDirectoryName = 'conformance';

/** The entry point the run command starts, relative to the fixture root. */
const driverScriptPath = `${driverDirectoryName}/driver.py`;

/** The fixture's virtual environment, relative to the fixture root. */
const venvDirectoryName = '.venv';

/** The venv's Python, by platform. */
const venvPythonPath =
  process.platform === 'win32' ? join('Scripts', 'python.exe') : join('bin', 'python');

/** The run variants: the `Client` and the `AsyncClient` (design §3.0.4). */
const pythonRunVariants: readonly string[] = ['sync', 'async'];

/** A line break as Windows, old Mac or POSIX tools write it. */
const lineBreakPattern = /\r\n?/g;

/** The fields every Python name-map entry shares: nothing positional, no params object, no WebSocket. */
const commonEntryFields = {
  positionalArguments: [],
  hasParamsArgument: false,
  webSocketEntry: null,
  browserWebSocketEntry: null,
} satisfies Partial<IPythonConformanceMethodName>;

/**
 * The body encodings sent raw as `content=` and typed `FileContent`, whose argument the driver passes
 * as its content alone: binary and NDJSON (`UploadBodyService`; a text body is a `str`).
 */
const fileContentEncodings: ReadonlySet<RequestEncoding> = new Set([
  RequestEncoding.binary,
  RequestEncoding.ndjson,
]);

/**
 * The Python target's conformance driver (F20, D69; M5 task 424): Python scripts that run a
 * scenario's calls through the fixture's SDK, installed into a uv venv, on the sync or the async
 * client.
 *
 * @remarks
 * - In a source checkout (the repository root holds `.cache/`), the prepare commands create
 *   `<root>/.venv` on the runtime leg's seeded Python (3.14 by default),
 *   with the uv variables of `<repo>/tools/seeds/python-environment.json`
 *   (`UV_PYTHON_INSTALL_DIR=<repo>/.cache/uv-python`, `UV_PYTHON_PREFERENCE=only-managed`, as task
 *   404's installs), and install `./sdk` with the leg's Pydantic major into it offline from the
 *   seeded wheelhouse, `<repo>/.cache/wheelhouse` (M5 task 426). They run in the fixture root.
 * - Outside a checkout, from the installed package, there are no prepare commands: the driver asks
 *   the runner for the leg's environment (`resolveCachedEnvironment`), which it installs into the user
 *   cache, online on first use, and gives each fixture a `<root>/.venv` over it with the SDK linked in
 *   (M18 task 1355, design 3 §9.5).
 * - The run command is the venv's Python, a program the prepare commands made (`builtBinary`, ruling
 *   ON-11), with the script and the run variant, `sync` or `async`, before the runner's
 *   `<input.json> <report.json>`.
 * - The name map names the methods the writer writes, under the names it writes them: snake_case
 *   members, and each argument's wire name with its Python keyword, because the script passes every
 *   argument by keyword.
 * - Every file is LF only, so the output is the same bytes on every platform (P3).
 */
export class PythonConformanceDriver implements IConformanceDriver {
  readonly target = pythonTarget;

  /** {@inheritDoc IConformanceDriver.sdkDirectoryName} */
  readonly sdkDirectoryName = pythonSdkDirectoryName;

  /** {@inheritDoc IConformanceDriver.runVariants} */
  readonly runVariants = pythonRunVariants;

  /** {@inheritDoc IConformanceDriver.buildVariants} */
  readonly buildVariants = singleConformanceBuildVariants;

  /**
   * @param pythonLayoutService - lists the written resources and methods.
   * @param clientEnvironmentService - tells whether the client takes an `environment` argument.
   * @param runtimeLeg - the Python and the Pydantic major the venv gets;
   *   {@link defaultPythonRuntimeLeg} by default.
   * @param repositoryDirectory - the folder holding `tools/seeds/` and `.cache/`; the repository
   *   root this file sits in by default. Without `.cache/` there, as in the installed package, the
   *   runner prepares the environment instead (`resolveCachedEnvironment`).
   */
  constructor(
    private readonly pythonLayoutService: PythonLayoutService,
    private readonly clientEnvironmentService: ClientEnvironmentService,
    private readonly runtimeLeg: IPythonRuntimeLeg = defaultPythonRuntimeLeg,
    private readonly repositoryDirectory: string = repositoryRoot,
  ) {}

  /**
   * {@inheritDoc IConformanceDriver.prepareCommands}
   *
   * @remarks
   * Two `uv` commands, offline: `uv venv --clear` on the runtime leg's Python with no Python download
   * (a venv an earlier non-isolated run left is replaced, never reused, so the venv is always on this
   * leg and holds no SDK an earlier build installed; uv 0.10.2 refuses an existing venv without it,
   * and `uv venv --help` reads "Remove any existing files or directories at the target path"), then
   * `uv pip install --offline --no-index -f <wheelhouse>` of `./sdk` and the leg's Pydantic
   * requirement (`pydantic<2` or `pydantic>=2`) into that venv.
   *
   * Outside a checkout, none: the runner prepares the venv (`resolveCachedEnvironment`).
   */
  prepareCommands(): readonly IToolCommand[] {
    if (!this.isSourceCheckout()) {
      return [];
    }
    const env = this.resolvePythonEnvironment();
    const wheelhouse = join(this.repositoryDirectory, seededWheelhousePath);
    const sdkArgument = `./${pythonSdkDirectoryName}`;
    return [
      {
        command: 'uv',
        toolchain: ToolchainKind.uv,
        args: [
          'venv',
          '--clear',
          '--offline',
          '--no-python-downloads',
          '--python',
          this.runtimeLeg.pythonVersion,
          venvDirectoryName,
        ],
        env,
      },
      {
        command: 'uv',
        toolchain: ToolchainKind.uv,
        args: [
          'pip',
          'install',
          '--offline',
          '--no-index',
          '-f',
          wheelhouse,
          '--python',
          venvDirectoryName,
          sdkArgument,
          pydanticMajorRequirements[this.runtimeLeg.pydanticMajor],
        ],
        env,
      },
    ];
  }

  /**
   * {@inheritDoc IConformanceDriver.resolveCachedEnvironment}
   *
   * @remarks
   * The runtime leg's Python, in `<root>/.venv`, the folder the run command starts the venv's Python
   * from. The SDK's `requirements-dev.lock` pins every package; a leg on the other Pydantic major than
   * the lock's adds its requirement, which replaces the lock's pin (fix round 1).
   */
  resolveCachedEnvironment(): IConformancePythonEnvironment | null {
    if (this.isSourceCheckout()) {
      return null;
    }
    const { pythonVersion, pydanticMajor } = this.runtimeLeg;
    return {
      pythonVersion,
      requirements:
        pydanticMajor === lockedPydanticMajor ? [] : [pydanticMajorRequirements[pydanticMajor]],
      venvDirectoryName,
    };
  }

  /**
   * Whether the driver runs in a stainlex source checkout with the caches it builds from: the seed
   * file, each folder it names (the seeded interpreters) and the wheelhouse. The installed package
   * carries none of them (ruling on task 1355, Q4); a checkout missing one builds the way the package
   * does (fix round 1).
   */
  private isSourceCheckout(): boolean {
    const environmentFile = join(this.repositoryDirectory, pythonEnvironmentFilePath);
    if (!existsSync(environmentFile)) {
      return false;
    }
    const { repositoryPaths } = JSON.parse(
      readFileSync(environmentFile, 'utf8'),
    ) as IPythonEnvironmentFile;
    return [...Object.values(repositoryPaths), seededWheelhousePath].every((path) =>
      existsSync(join(this.repositoryDirectory, path)),
    );
  }

  /**
   * Reads the uv variables that pin the venv to the seeded interpreters, from the file the seed tools
   * read too (`tools/seeds/python-environment.json`), so the two cannot drift.
   *
   * @returns `UV_PYTHON_INSTALL_DIR`, resolved against the repository root, and `UV_PYTHON_PREFERENCE`.
   */
  private resolvePythonEnvironment(): IToolEnvironmentVariable[] {
    const environmentFile = join(this.repositoryDirectory, pythonEnvironmentFilePath);
    const { repositoryPaths, values } = JSON.parse(
      readFileSync(environmentFile, 'utf8'),
    ) as IPythonEnvironmentFile;
    return [
      ...Object.entries(repositoryPaths).map(([name, path]) => ({
        name,
        value: join(this.repositoryDirectory, path),
      })),
      ...Object.entries(values).map(([name, value]) => ({ name, value })),
    ];
  }

  /**
   * Builds the name map of one SDK.
   *
   * @param model - the SDK model of the fixture's SDK, inside the writer's scope.
   * @returns the client options (the model's, then `environment` when the client takes one, then the
   *   built-ins it does not name), the request
   *   options, one `request` entry per written HTTP method, then one `webhookUnwrap` entry per
   *   written webhook-unwrap method, the resources in config order.
   */
  buildNameMap(model: ISdkModel): IPythonConformanceNameMap {
    const modelOptionNames = new Set(model.client.options.map(({ name }) => name));
    const { pythonLayoutService } = this;
    return {
      clientOptions: [
        ...model.client.options.map(({ name }) => ({ neutral: name, target: name })),
        ...(this.clientEnvironmentService.hasNamedEnvironments(model.client)
          ? [environmentClientOptionName]
          : []),
        ...builtInClientOptionNames.filter(({ neutral }) => !modelOptionNames.has(neutral)),
      ],
      requestOptions: [
        ...builtInRequestOptionNames,
        ...(model.client.idempotencyHeader === null ? [] : [idempotencyKeyRequestOptionName]),
      ],
      methods: [
        ...pythonLayoutService
          .listWrittenResources(model)
          .flatMap((location) =>
            pythonLayoutService
              .listWrittenMethods(location.resource.methods)
              .map((method) => this.toRequestEntry(location, method)),
          ),
        ...pythonLayoutService.listWebhookResources(model).flatMap(({ resource, propertyPath }) =>
          listWrittenWebhookMethods(resource).map(({ name }) => ({
            ...commonEntryFields,
            neutral: `${resource.name}.${name}`,
            memberPath: [...propertyPath, name],
            argumentNames: [...webhookUnwrapArgumentNames],
            callShape: ConformanceCallShape.webhookUnwrap,
            hasRequestOptionsArgument: false,
            contentArgument: null,
          })),
        ),
      ],
    };
  }

  /** {@inheritDoc IConformanceDriver.files} */
  files(model: ISdkModel): readonly IOutputFile[] {
    return [
      ...driverScriptNames.map((name) => ({
        path: `${driverDirectoryName}/${name}`,
        content: readFileSync(join(scriptDirectory, name), 'utf8').replace(lineBreakPattern, '\n'),
      })),
      {
        path: `${driverDirectoryName}/name-map.json`,
        content: `${JSON.stringify(this.buildNameMap(model), null, 2)}\n`,
      },
    ];
  }

  /**
   * {@inheritDoc IConformanceDriver.runCommand}
   *
   * @remarks
   * `<root>/.venv/<python> <root>/conformance/driver.py <runVariant>`, run as a built binary; the
   * runner appends `<input.json> <report.json>`.
   */
  runCommand(directory: string, runVariant: string): IToolCommand {
    return {
      command: join(directory, venvDirectoryName, venvPythonPath),
      toolchain: ToolchainKind.builtBinary,
      args: [join(directory, driverScriptPath), runVariant],
    };
  }

  /**
   * One written HTTP method's entry: each parameter Python writes, by wire name and by the Python
   * name the writer gives it (`PythonLayoutService.listWrittenParameters`),
   * reached through the resource's client property (`trip-details` is `trip_details`, task 476).
   */
  private toRequestEntry(
    { names, propertyPath }: IWrittenResource,
    method: IMethodModel,
  ): IPythonConformanceMethodName {
    const parameters = this.pythonLayoutService.listWrittenParameters(method);
    const isFileContent =
      method.requestEncoding !== null && fileContentEncodings.has(method.requestEncoding);
    const contentParameter = parameters.find(
      ({ isPositional, location }) => isPositional && location === ParameterLocation.body,
    );
    return {
      ...commonEntryFields,
      neutral: [...names, method.name].join('.'),
      memberPath: [...propertyPath, method.name],
      argumentNames: parameters.map(({ wireName, name }) => ({ neutral: wireName, target: name })),
      callShape: ConformanceCallShape.request,
      hasRequestOptionsArgument: true,
      contentArgument: isFileContent ? (contentParameter?.name ?? null) : null,
    };
  }
}
