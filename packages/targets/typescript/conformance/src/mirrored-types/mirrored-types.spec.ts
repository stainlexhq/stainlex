import type { JsonValue as SourceJsonValue } from '@stainlex/config';
import type {
  ErrorKind as SourceErrorKind,
  IDriverCallOutcome as SourceDriverCallOutcome,
  IDriverError as SourceDriverError,
  IDriverFileArgument as SourceDriverFileArgument,
  IDriverFileArgumentValue as SourceDriverFileArgumentValue,
  IDriverInput as SourceDriverInput,
  IDriverReport as SourceDriverReport,
  IDriverResponse as SourceDriverResponse,
  IScenarioCall as SourceScenarioCall,
  IWebhookSigning as SourceWebhookSigning,
  IWebSocketStep as SourceWebSocketStep,
} from '@stainlex/conformance';
import type {
  ConformanceCallShape as SourceConformanceCallShape,
  IConformanceMethodName as SourceConformanceMethodName,
  IConformanceNameMap as SourceConformanceNameMap,
  IConformanceNamePair as SourceConformanceNamePair,
  IConformanceWebSocketEntry as SourceConformanceWebSocketEntry,
  IMcpDriverManifest as SourceMcpDriverManifest,
} from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import type { IMcpDriverManifest } from '../../mcp/interfaces/i-mcp-driver-manifest';
import type { ConformanceCallShape } from '../conformance-call-shape';
import type { ErrorKind } from '../error-kind';
import type { IConformanceMethodName } from '../interfaces/i-conformance-method-name';
import type { IConformanceNameMap } from '../interfaces/i-conformance-name-map';
import type { IConformanceNamePair } from '../interfaces/i-conformance-name-pair';
import type { IConformanceWebSocketEntry } from '../interfaces/i-conformance-web-socket-entry';
import type { IDriverCallOutcome } from '../interfaces/i-driver-call-outcome';
import type { IDriverError } from '../interfaces/i-driver-error';
import type {
  IDriverFileArgument,
  IDriverFileArgumentValue,
} from '../interfaces/i-driver-file-argument';
import type { IDriverInput } from '../interfaces/i-driver-input';
import type { IDriverReport } from '../interfaces/i-driver-report';
import type { IDriverResponse } from '../interfaces/i-driver-response';
import type { JsonValue } from '../interfaces/i-json-value';
import type { IScenarioCall } from '../interfaces/i-scenario-call';
import type { IWebSocketStep } from '../interfaces/i-web-socket-step';
import type { IWebhookSigning } from '../interfaces/i-webhook-signing';

/*
 * The drift check for the template's mirrored types.
 *
 * The template cannot import `@stainlex/*` (the placement rule for `conformance/`), so it keeps copies
 * of the shapes it shares with writer-kit, config and the conformance harness. This spec compares each
 * copy with its source, in the direction the data flows, and `tsc -p conformance/tsconfig.json` (part
 * of `pnpm typecheck`) fails when one drifts. The runtime assertion only keeps the spec a test.
 *
 * - Exact equality: the MCP driver's manifest, the name-map types (writer-kit writes them, the template reads them), `JsonValue`,
 *   `IDriverResponse`, and `IDriverError` and `IDriverCallOutcome`. `IConformanceMethodName` carries
 *   `ConformanceCallShape` and the last two carry `ErrorKind`, so they are compared with each enum
 *   member replaced by its value, because two enums are never assignable.
 * - Template to source: `IDriverReport`, which the template writes and the harness reads.
 * - Source to template: `IScenarioCall`, `IDriverInput`, `IDriverFileArgument` and its `{ $file }`
 *   wrapper `IDriverFileArgumentValue`, `IWebSocketStep` and `IWebhookSigning`, which the harness
 *   writes and the template reads. `CallMode` is assignable to the template's `mode: string`,
 *   `FileSource` to its `source: string`, and `WebhookSignatureKind` to its `signatures: string[]`.
 *   `IScenarioCall`, `IDriverFileArgument`, `IWebSocketStep` and `IWebhookSigning` also have the same
 *   keys as their sources, so a key the template lacks (an optional one, which assignability allows)
 *   fails.
 */

/** `true` exactly when `A` and `B` are the same type (the generic-function identity idiom). */
type Equals<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;

/** `true` exactly when `A` is assignable to `B`. */
type IsAssignable<A, B> = [A] extends [B] ? true : false;

/** The mirrored enums, of either declaration, which the checks compare by value. */
type MirroredEnum = ErrorKind | SourceErrorKind | ConformanceCallShape | SourceConformanceCallShape;

/** A type with every mirrored enum member replaced by its string value. */
type WithKindValues<T> = T extends MirroredEnum
  ? `${T}`
  : T extends ReadonlyArray<infer E>
    ? Array<WithKindValues<E>>
    : T extends object
      ? { [K in keyof T]: WithKindValues<T[K]> }
      : T;

/** Each entry type-checks only as `true`: one per mirrored type. */
type MirrorChecks = [
  Equals<IConformanceNamePair, SourceConformanceNamePair>,
  Equals<`${ConformanceCallShape}`, `${SourceConformanceCallShape}`>,
  Equals<IConformanceWebSocketEntry, SourceConformanceWebSocketEntry>,
  Equals<WithKindValues<IConformanceMethodName>, WithKindValues<SourceConformanceMethodName>>,
  Equals<WithKindValues<IConformanceNameMap>, WithKindValues<SourceConformanceNameMap>>,
  Equals<WithKindValues<IMcpDriverManifest>, WithKindValues<SourceMcpDriverManifest>>,
  Equals<JsonValue, SourceJsonValue>,
  Equals<`${ErrorKind}`, `${SourceErrorKind}`>,
  Equals<WithKindValues<IDriverError>, WithKindValues<SourceDriverError>>,
  Equals<IDriverResponse, SourceDriverResponse>,
  Equals<WithKindValues<IDriverCallOutcome>, WithKindValues<SourceDriverCallOutcome>>,
  IsAssignable<WithKindValues<IDriverReport>, WithKindValues<SourceDriverReport>>,
  IsAssignable<SourceScenarioCall, IScenarioCall>,
  Equals<keyof IScenarioCall, keyof SourceScenarioCall>,
  IsAssignable<SourceDriverInput, IDriverInput>,
  IsAssignable<SourceDriverFileArgument, IDriverFileArgument>,
  Equals<keyof IDriverFileArgument, keyof SourceDriverFileArgument>,
  IsAssignable<SourceDriverFileArgumentValue, IDriverFileArgumentValue>,
  IsAssignable<SourceWebSocketStep, IWebSocketStep>,
  Equals<keyof IWebSocketStep, keyof SourceWebSocketStep>,
  IsAssignable<SourceWebhookSigning, IWebhookSigning>,
  Equals<keyof IWebhookSigning, keyof SourceWebhookSigning>,
];

const mirrorChecks: MirrorChecks = [
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
  true,
];

describe('the mirrored types', () => {
  it('match their sources, as tsc -p conformance/tsconfig.json checks', () => {
    expect(mirrorChecks.every(Boolean)).toBe(true);
  });
});
