import { ArrayFormat, NestedFormat } from '@stainlex/sdk-model';

import { CliBodyKind } from '../enums/cli-body-kind.enum.js';
import type { ICliGoImport } from '../interfaces/i-cli-go-import.js';
import type { ICliModuleIdentity } from '../interfaces/i-cli-module-identity.js';

/**
 * The name every resource file imports the Go SDK by. Always this one, not the SDK's own package name, which
 * could repeat any name of package `cmd` or of a handler.
 */
export const sdkImportName = 'sdk';

/** The packages of the standard library a resource file may import. */
export const standardImports = {
  context: { name: null, path: 'context' },
  http: { name: null, path: 'net/http' },
  json: { name: null, path: 'encoding/json' },
  os: { name: null, path: 'os' },
} satisfies Record<string, ICliGoImport>;

/** The third-party packages a resource file may import. */
export const libraryImports = {
  cli: { name: null, path: 'github.com/urfave/cli/v3' },
  gjson: { name: null, path: 'github.com/tidwall/gjson' },
} satisfies Record<string, ICliGoImport>;

/** The packages of the Go SDK and of the CLI itself a resource file may import. */
export type CliModuleImports = Readonly<
  Record<'apiquery' | 'mocktest' | 'option' | 'requestflag' | 'sdk', ICliGoImport>
>;

/**
 * The imports whose paths depend on the CLI's and the SDK's module paths.
 *
 * @param identity - the module paths.
 * @returns the imports.
 */
export const toModuleImports = ({
  modulePath,
  sdkModulePath,
}: ICliModuleIdentity): CliModuleImports => ({
  apiquery: { name: null, path: `${modulePath}/internal/apiquery` },
  mocktest: { name: null, path: `${modulePath}/internal/mocktest` },
  option: { name: null, path: `${sdkModulePath}/option` },
  requestflag: { name: null, path: `${modulePath}/internal/requestflag` },
  sdk: { name: sdkImportName, path: sdkModulePath },
});

/** The runtime's constant for each body kind (M10 design §3.2, task 798). */
export const bodyKindConstants: Readonly<Record<CliBodyKind, string>> = {
  [CliBodyKind.emptyBody]: 'EmptyBody',
  [CliBodyKind.applicationJson]: 'ApplicationJSON',
  [CliBodyKind.multipartFormEncoded]: 'MultipartFormEncoded',
  [CliBodyKind.formUrlEncoded]: 'FormURLEncoded',
  [CliBodyKind.applicationOctetStream]: 'ApplicationOctetStream',
};

/** The `apiquery` constant of each `query_settings.array_format`. */
export const arrayQueryFormats: Readonly<Record<ArrayFormat, string>> = {
  [ArrayFormat.comma]: 'ArrayQueryFormatComma',
  [ArrayFormat.repeat]: 'ArrayQueryFormatRepeat',
  [ArrayFormat.indices]: 'ArrayQueryFormatIndices',
  [ArrayFormat.brackets]: 'ArrayQueryFormatBrackets',
};

/** The `apiquery` constant of each `query_settings.nested_format`. */
export const nestedQueryFormats: Readonly<Record<NestedFormat, string>> = {
  [NestedFormat.brackets]: 'NestedQueryFormatBrackets',
  [NestedFormat.dots]: 'NestedQueryFormatDots',
};

/**
 * Names a command's handler after its variable: `accountsList` is run by `handleAccountsList`.
 *
 * @param goVariable - the command's variable.
 * @returns the function's name.
 */
export const toHandlerName = (goVariable: string): string =>
  `handle${goVariable.charAt(0).toUpperCase()}${goVariable.slice(1)}`;
