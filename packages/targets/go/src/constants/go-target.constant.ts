import type { IGoTargetModel } from '@stainlex/sdk-model';

import { GoSurface } from '../enums/go-surface.enum.js';

/**
 * The target name the Go writer answers to under `targets` in `stainless.yml`, and names in the
 * findings it raises. Declared once in writer-kit, so the Go AST merge in repo reads the same name.
 */
export { goTarget } from '@stainlex/writer-kit';

/** What opens a comment line in a generated Go file: the marker `settings.file_header` is written behind (F34). */
export const goCommentMarker = '//';

/** The module path the runtime templates import themselves by, replaced with the SDK's module path. */
export const runtimeModulePath = 'stainlex.invalid/runtime';

/**
 * The runtime layers under the package's `runtime/` that one SDK is shipped from, by its surface,
 * laid onto one path space: `common`, the files both surfaces share (M5 design §3.2), then the
 * surface's own (F23; task 444 selects the surface).
 */
export const runtimeLayerNames: Readonly<Record<GoSurface, readonly string[]>> = {
  [GoSurface.v1]: ['common', 'v1'],
  [GoSurface.v2]: ['common', 'v2'],
};

/**
 * The client struct's name when `options.client_name` is not set (config-reference-targets.md,
 * `targets.go.options.client_name`; H:client.go:19@8dd4897), as the runtime's `client.go` template
 * spells its receivers.
 */
export const defaultGoClientName = 'Client';

/**
 * Names the client struct: `options.client_name`, else `Client`. Its constructor is `New<Name>`
 * (config-reference-targets.md, retrieved 2026-10-28: "the constructor becomes `New<Name>`").
 *
 * @param goTargetModel - the Go target, or `null` when `targets.go` is absent.
 * @returns the struct's name.
 */
export const resolveGoClientName = (goTargetModel: IGoTargetModel | null): string =>
  goTargetModel?.clientName ?? defaultGoClientName;

/** The options member the client and every service hold (H:client.go:20, health.go:23@8dd4897). */
export const goOptionsMemberName = 'Options';

/** The suffix of a Go test file: the runtime's own tests, which no SDK is shipped. */
export const goTestFileSuffix = '_test.go';

/** The package name the runtime's root-package templates declare, replaced with the SDK's package name. */
export const runtimePackageName = 'stainlexsdk';

/** The client name the runtime's `User-Agent` names, replaced with the SDK's client name. */
export const runtimeClientName = 'StainlexClient';

/**
 * The first line of a file the reference SDK marks as generated, which a runtime template keeps and
 * the writer replaces with the stainlex header (go-output-observed-v1, "Provenance of a file":
 * H:client.go:1@8dd4897). A fixed runtime file has no such line and ships as it is.
 */
export const referenceBannerLine =
  '// File generated from our OpenAPI spec by Stainless. See CONTRIBUTING.md for details.';

/**
 * A slot line in a runtime or driver template: its indent, the marker `// stainlex:slot `, then the
 * slot's name. The one declaration of the marker; `GoSourceService.fillSlots` replaces each line.
 */
export const templateSlotLinePattern = /^[\t ]*\/\/ stainlex:slot (\S+)$/gm;

/**
 * The `go` directive of a new SDK when `options.go_language_version` is not set: F23's stainlex
 * choice for a new SDK, `1.22` (f23-go.md, "Supported Go"; the Stainless default is UNCONFIRMED).
 */
export const defaultGoLanguageVersion = '1.22';

/**
 * The version a new SDK starts at, written to `internal/version.go` until its releases set their own.
 * It matches the TypeScript target's first version; the Stainless Go value is UNCONFIRMED.
 */
export const newSdkVersion = '0.1.0-alpha.1';

/**
 * The host a module path is derived on: `github.com/<org>/<repo>`, as all four observed SDKs have it
 * (go-output-observed-v1, "Module and dependencies"; A:go.mod:1@80df704, H:go.mod:1@8dd4897,
 * K:go.mod:1@4b86a0d, O:go.mod:1@f279718). None carries a `/vN` suffix, so none is added: the
 * documented rule that it is appended from major version 2 stays UNCONFIRMED.
 */
export const derivedModuleHost = 'github.com';

/** The scope the name-clash check gives the SDK's root package, where the generated types live. */
export const goRootPackageScope = 'the root package';

/** The resource path the config's `$shared` models carry (`IModelDefinition.resourcePath`). */
export const sharedResourceName = '$shared';

/**
 * The package `$shared` models are written in, `shared/shared.go`; a root file refers to them as
 * `shared.<Name>` (H:instance.go:1138@8dd4897, H:shared/shared.go:3@8dd4897).
 */
export const sharedPackageName = 'shared';

/**
 * A reference to the `shared` package in declarations: `shared.` before a type name, outside a
 * comment and a string, which makes a root file import the package (moved here from
 * `GoResourceFileService` in task 636 B3-v1, so v1's resource files use it too).
 */
export const sharedReferencePattern = new RegExp(
  String.raw`^[^/"]*\b${sharedPackageName}\.[A-Z]`,
  'm',
);

/** The scope the name-clash check gives the `shared` package's top-level names. */
export const goSharedPackageScope = 'the shared package';
