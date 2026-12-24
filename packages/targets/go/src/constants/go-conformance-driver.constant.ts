import { type ISdkModel, type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';
import type { IConformanceBuildVariant, IToolEnvironmentVariable } from '@stainlex/writer-kit';

/**
 * The Go driver's build variants (M5 design §3.0.4): every fixture is built on the v1 surface, the
 * default, and on v2, which `enable_v2` selects (task 444).
 */
export const goConformanceBuildVariants: readonly IConformanceBuildVariant[] = [
  { name: 'v1', targetOptions: {} },
  { name: 'v2', targetOptions: { enable_v2: true } },
];

/**
 * The folder under the fixture root that the Go SDK is written to, which the driver module replaces
 * the SDK with (`IConformanceDriver.sdkDirectoryName`). Unconfirmed name.
 */
export const goSdkDirectoryName = 'sdk-go';

/** The driver's own module path; it never ships, so it names no SDK. */
export const goDriverModulePath = 'stainlex.invalid/conformance';

/**
 * The module path a conformance fixture's SDK gets when the fixture names none: this prefix and the
 * fixture's name. The `.invalid` host (RFC 2606) never resolves, so it names no real host, and the
 * path differs from {@link goDriverModulePath}, which replaces it.
 */
export const goFixtureModulePathPrefix = 'stainlex.invalid/fixtures/';

/** The driver program the compile writes into `build/`, with Windows' extension there. */
export const goDriverBinaryName = process.platform === 'win32' ? 'driver.exe' : 'driver';

/**
 * The offline Go build's variables, relative to the repository root (`IGoEnvironmentFile`); the Go
 * seed reads the same file.
 */
export const goEnvironmentFilePath = 'tools/seeds/go-environment.json';

/**
 * What the driver compile adds to the user's own Go environment outside a source checkout (M18 task
 * 1355, ruling Q2): the driver module has no `go.sum`, so `-mod=mod` lets Go record its modules,
 * fetched through the user's `GOPROXY` into the user's module cache and verified against the user's
 * `GOSUMDB`; `GOWORK=off` keeps a workspace around the fixtures out. `-mod=mod` is added to the user's own
 * `GOFLAGS`, never replacing it (fix round 2): a later `-mod` flag wins in Go's flag parsing.
 */
export const goPackageEnvironment: readonly IToolEnvironmentVariable[] = [
  { name: 'GOFLAGS', value: '-mod=mod', isAppended: true },
  { name: 'GOWORK', value: 'off' },
];

/**
 * What Go prints when `GOPROXY=off` stops it fetching a module the cache lacks (`go: <module>: module lookup
 * disabled by GOPROXY=off`, observed on go1.27.3): only this makes a failed cache probe a cold cache (fix round 2).
 */
export const goCacheMissPattern = /module lookup disabled by GOPROXY=off/u;

/** What `conformance --offline` adds outside a checkout: Go may use only its module cache. */
export const goOfflineProxy: IToolEnvironmentVariable = { name: 'GOPROXY', value: 'off' };

/**
 * The Go toolchain the driver compiles on when none is given: `local`, the `go` on `PATH`, which
 * never fetches a toolchain. A `check:matrix` cell names another (`GOTOOLCHAIN=go1.22.12`), which
 * the composition root passes in.
 */
export const defaultGoToolchain = 'local';

/**
 * Whether a v1 field's value type decodes from JSON: a primitive, an enum, or a list of those. A
 * model, a union or a map does not, as its params form holds `param.Field`s (moved out of
 * `GoDriverCallService` in M18 task 1334, unchanged).
 *
 * @param type - the field's type.
 * @param model - the SDK model, which declares the models the type names.
 * @returns whether it decodes.
 */
export const isV1DecodableType = (type: TypeReference, model: ISdkModel): boolean => {
  if (type.kind === TypeReferenceKind.array) {
    return isV1DecodableType(type.items, model);
  }
  if (type.kind === TypeReferenceKind.model) {
    const definition = model.models.find(({ name }) => name === type.name);
    return definition?.nonObjectType?.kind === TypeReferenceKind.enum;
  }
  return type.kind === TypeReferenceKind.primitive || type.kind === TypeReferenceKind.enum;
};

/**
 * The statement that sets a v1 params field from its argument: through the SDK's `F`, or `Null`
 * for a JSON null, when its value type decodes from JSON (`isV1DecodableType`); else through `Raw`,
 * which sends the argument's JSON as it is.
 *
 * @param head - the setter's leading arguments: the arguments, the name, whether it is required
 *   and the field's address.
 * @param isDecodable - whether the field's value type decodes from JSON.
 * @returns the statement, before `; err != nil`.
 */
export const toV1FieldSetter = (head: string, isDecodable: boolean): string =>
  isDecodable
    ? `err := setField(${head}, sdk.F, sdk.Null)`
    : `err := setRawField(${head}, sdk.Raw)`;

/**
 * The statement that sets the v1 field holding a list of objects sent whole
 * (`IGoV1ParamsStruct.wholeBody`, M18 task 1334): the field is a bare list of the model's params
 * form, which cannot be decoded from JSON, so `setElements` builds each element from its own
 * arguments, one property setter at a time (`toV1FieldSetter`).
 *
 * @param head - the setter's leading arguments, as `toV1FieldSetter` takes them.
 * @param elementType - the element's Go type, for example `sdk.UserParam`.
 * @param propertySetters - each property's setter, reading `item` into `element`.
 * @returns the statement, before `; err != nil`, over several lines.
 */
export const toV1ElementsSetter = (
  head: string,
  elementType: string,
  propertySetters: readonly string[],
): string =>
  [
    `err := setElements(${head}, func(item map[string]json.RawMessage) (${elementType}, error) {`,
    `\t\t\telement := ${elementType}{}`,
    ...propertySetters.flatMap((setter) => [
      `\t\t\tif ${setter}; err != nil {`,
      '\t\t\t\treturn element, err',
      '\t\t\t}',
    ]),
    '\t\t\treturn element, nil',
    '\t\t})',
  ].join('\n');
