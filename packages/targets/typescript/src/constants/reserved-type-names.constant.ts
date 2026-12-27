/** The list type's name, written as `Array<T>` (F21). */
export const arrayTypeName = 'Array';

/** The string-keyed map type's name, written as `Record<string, T>` (F21). */
export const mapTypeName = 'Record';

/** The error classes' namespace, imported as `Errors` into a resource file or the client file (F10). */
export const errorsNamespaceName = 'Errors';

/**
 * The `$shared` models file's namespace, `import * as Shared from './shared'`, as
 * grid-js-sdk-417cbde7 `src/resources/beneficial-owners.ts:4` imports it and writes
 * `Shared.BeneficialOwner` (`:44`); its `shared.ts:3` imports itself the same way (F21).
 */
export const sharedNamespaceName = 'Shared';

/** The JSON Lines response decoder, imported into a file with such a method (F14, MB-1). */
export const jsonLinesDecoderTypeName = 'JSONLDecoder';

/** The server-sent event stream, imported into a file with a streaming method (F14). */
export const streamTypeName = 'Stream';

/** The package version constant the client file imports (F10). */
export const versionConstantName = 'VERSION';

/**
 * The names the TypeScript writer uses unqualified inside type members: the global `Array` and
 * `Record`, and the runtime bindings a generated file imports (`Errors`, `JSONLDecoder`, `Stream`).
 *
 * @remarks
 * The one source of these names. The writer renders arrays and maps with them
 * (`TypeDeclarationService`) and reports them as `ISdkTargetWriter.reservedTypeNames`, so nested type
 * naming never gives a nested type one of them: inside its namespace it would hide the global
 * (ruling M33, D46). Sorted, as the SDK model source's union of every writer's names is.
 */
export const reservedTypeNames: readonly string[] = [
  arrayTypeName,
  errorsNamespaceName,
  jsonLinesDecoderTypeName,
  mapTypeName,
  streamTypeName,
];
