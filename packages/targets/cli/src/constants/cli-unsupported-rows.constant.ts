import { type IUnwritableShapeRow, ShapeEvidence, UnwritableShapeKind } from '@stainlex/writer-kit';

import { cliShapeOwner } from './cli-target.constant.js';

/** Declares one row of the CLI refusal registry: every one is F30's, of kind `notYetWritten`. */
const toCliRow = (
  reason: string,
  userPhrase: string,
  evidence: ShapeEvidence,
): IUnwritableShapeRow => ({
  kind: UnwritableShapeKind.notYetWritten,
  userPhrase,
  reason,
  owner: cliShapeOwner,
  evidence,
});

/** Declares one row of a method that is left out with a Warning. */
const toLeftOutRow = (...texts: Parameters<typeof toCliRow>): IUnwritableShapeRow => ({
  ...toCliRow(...texts),
  isLeftOutWithWarning: true,
});

/**
 * The methods the CLI leaves out with a Warning, as Stainless does (cli.md, unsupported cases; M10
 * design §3.9). They stay in the Go SDK and never stop the target.
 */
export const cliMethodRows = {
  unsupportedMethodType: toLeftOutRow(
    'not an HTTP request, left out with a Warning (cli.md, unsupported cases; design §3.9)',
    'webhook and WebSocket methods have no command',
    ShapeEvidence.unseen,
  ),
  unsupportedCookie: toLeftOutRow(
    'a cookie parameter, left out with a Warning (cli.md, unsupported cases; design §3.9)',
    'cookie parameters are not supported',
    ShapeEvidence.unseen,
  ),
  unsupportedContentType: toLeftOutRow(
    'a request body other than JSON, multipart, form or octet-stream, left out with a Warning (cli.md, unsupported cases; design §3.9)',
    'a request body of this type is not supported',
    ShapeEvidence.unseen,
  ),
} satisfies Record<string, IUnwritableShapeRow>;

/** What stops the CLI target as a whole (M10 design §3.1, §4.2). */
export const cliTargetRows = {
  commandNameCollision: toCliRow(
    'two commands or groups of one kebab-case name (design §3.1)',
    'two commands have the same name',
    ShapeEvidence.notApplicable,
  ),
  goModuleUnresolved: toCliRow(
    'no Go module path for the CLI, or to import the SDK by (design §4.2, R42)',
    'the Go module path is not set',
    ShapeEvidence.notApplicable,
  ),
  goModulePathNotAllowed: toCliRow(
    'the module path is written in `go.mod`, the imports and the scripts, so Go must allow it (go.dev/ref/mod)',
    'the Go module path is not one Go allows',
    ShapeEvidence.notApplicable,
  ),
  binaryNameNotAllowed: toCliRow(
    'the binary name is the folder in `cmd/`, so an import path must allow it (go.dev/ref/mod)',
    'the binary name cannot name a Go command',
    ShapeEvidence.notApplicable,
  ),
  goSdkVersionMismatch: toCliRow(
    'the major version of the Go SDK differs from its module path (go.dev/ref/mod)',
    'the Go SDK version does not fit its module path',
    ShapeEvidence.notApplicable,
  ),
  goVersionTooLow: toCliRow(
    'a `go_language_version` lower than the modules the CLI requires, or its Go SDK, declare (D202, R45)',
    'the Go version is too low for the modules the CLI is built on',
    ShapeEvidence.notApplicable,
  ),
  homebrewTapInvalid: toCliRow(
    'the release pushes the cask to the repository `publish.homebrew.tap_repo` names (F39, D207)',
    'the Homebrew tap is not a GitHub repository',
    ShapeEvidence.notApplicable,
  ),
} satisfies Record<string, IUnwritableShapeRow>;
