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

/**
 * The methods the CLI leaves out with a Warning, as Stainless does (cli.md, unsupported cases; M10
 * design §3.9). They stay in the Go SDK and never stop the target.
 */
export const cliMethodRows = {
  unsupportedMethodType: toCliRow(
    'not an HTTP request, left out with a Warning (cli.md, unsupported cases; design §3.9)',
    'webhook and WebSocket methods have no command',
    ShapeEvidence.unseen,
  ),
  unsupportedCookie: toCliRow(
    'a cookie parameter, left out with a Warning (cli.md, unsupported cases; design §3.9)',
    'cookie parameters are not supported',
    ShapeEvidence.unseen,
  ),
  unsupportedContentType: toCliRow(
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
    'a `go_language_version` lower than the modules the CLI requires declare (D202, R45)',
    'the Go version is too low for the modules the CLI is built on',
    ShapeEvidence.notApplicable,
  ),
} satisfies Record<string, IUnwritableShapeRow>;

/**
 * What the CLI writes in a form no pinned Stainless CLI shows (M10 appendix §B, U-1 to U-3): listed in
 * the support matrix as UNCONFIRMED, never refused.
 */
export const cliUnconfirmedRows = {
  clientMethodCommand: toCliRow(
    'U-1: a `$client` method as a command at the root',
    'written, in an unconfirmed form: a `$client` method is a command at the root',
    ShapeEvidence.unseen,
  ),
  formatDefaults: toCliRow(
    'U-2: `default_format`, `default_json_get_format`, `default_error_format`, `cli.format` and `cli.filter`',
    'written, in an unconfirmed form: the default output formats and the method `cli.format` and `cli.filter`',
    ShapeEvidence.unseen,
  ),
  streamingCommand: toCliRow(
    'U-3: a streaming method prints one event per line',
    'written, in an unconfirmed form: a streaming method prints one event per line',
    ShapeEvidence.unseen,
  ),
} satisfies Record<string, IUnwritableShapeRow>;
