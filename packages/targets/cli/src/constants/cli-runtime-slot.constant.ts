import { ArrayFormat } from '@stainlex/sdk-model';

import type { ICliModuleIdentity } from '../interfaces/i-cli-module-identity.js';

/** The CLI's own module path as the fixed runtime imports it. */
const runtimeModulePath = 'stainlex.invalid/cli';

/** The Go SDK's module path as the fixed runtime imports it, as the Go target's own runtime does. */
const runtimeSdkModulePath = 'stainlex.invalid/runtime';

/** The one line of the fixed runtime that says how a multipart body writes a list. */
const multipartFormatLine = 'const multipartArrayFormat = apiform.FormatRepeat\n';

/** The runtime's name (`internal/apiform`) of each `multipart_settings.array_format`. */
const multipartFormatNames: Readonly<Record<ArrayFormat, string>> = {
  [ArrayFormat.comma]: 'FormatComma',
  [ArrayFormat.repeat]: 'FormatRepeat',
  [ArrayFormat.indices]: 'FormatIndicesBrackets',
  [ArrayFormat.brackets]: 'FormatBrackets',
};

/**
 * What an unfilled slot looks like: a placeholder module path, or a name in double braces. The first
 * group is the slot, without its braces.
 */
export const unfilledSlotPattern = /(stainlex\.invalid(?:\/\w+)?)|\{\{(\w+)\}\}/u;

/**
 * Lists the slots of the fixed CLI runtime (M10 task 803). The files compile and are tested with the
 * slots unfilled, so a slot in Go code is itself valid Go. No runtime file differs between the two Go
 * surfaces: they share the SDK's `option` package, the only one the runtime imports (D201).
 *
 * @param identity - the CLI's module, its binary and the Go SDK's module.
 * @param arrayFormat - `multipart_settings.array_format`.
 * @returns each slot's text in the runtime, with the text that replaces it.
 */
export const listRuntimeSlots = (
  { binaryName, modulePath, sdkModulePath }: ICliModuleIdentity,
  arrayFormat: ArrayFormat,
): ReadonlyMap<string, string> =>
  new Map([
    [runtimeModulePath, modulePath],
    [runtimeSdkModulePath, sdkModulePath],
    ['{{binary}}', binaryName],
    [
      multipartFormatLine,
      multipartFormatLine.replace('FormatRepeat', multipartFormatNames[arrayFormat]),
    ],
  ]);
