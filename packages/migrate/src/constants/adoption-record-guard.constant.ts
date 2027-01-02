import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';

import { AcceptedDriftKind } from '../enums/accepted-drift-kind.enum.js';
import type { IAdoptionRecord } from '../interfaces/i-adoption-record.js';

/**
 * Whether a JSON value is a string, or `null` when that is allowed.
 *
 * @param value - the value, if there is one.
 * @param isNullable - whether `null` is accepted.
 * @returns the verdict.
 */
const isTextField = (value: JsonValue | undefined, isNullable: boolean): boolean =>
  typeof value === 'string' || (isNullable && value === null);

/**
 * Whether a JSON value is a list of strings.
 *
 * @param value - the value, if there is one.
 * @returns the verdict.
 */
const isTextList = (value: JsonValue | undefined): boolean =>
  isJsonArray(value) && value.every((item) => typeof item === 'string');

/**
 * Whether a JSON value is step 5's conflict, as `IIntegrationConflict` records it, or `null`.
 *
 * @param value - the value, if there is one.
 * @returns the verdict.
 */
const isConflictField = (value: JsonValue | undefined): boolean =>
  value === null ||
  (isJsonObject(value) &&
    isTextField(value.previousGenerated, false) &&
    isTextField(value.conflictingCommit, false) &&
    isTextList(value.conflictingPaths) &&
    typeof value.isMergeVetFailure === 'boolean');

/**
 * Whether a JSON value is step 5's integration, as `IAdoptionIntegration` records it.
 *
 * @param value - the value, if there is one.
 * @returns the verdict.
 */
const isIntegrationField = (value: JsonValue | undefined): boolean =>
  isJsonObject(value) &&
  isTextField(value.baseGenerated, false) &&
  isTextField(value.adoptedGenerated, false) &&
  isTextField(value.baseIntegrated, false) &&
  isTextField(value.adoptedIntegrated, true) &&
  isConflictField(value.conflict) &&
  isTextList(value.resolvedPaths);

/** The accepted kinds a record may name. */
const acceptedDriftKinds: readonly string[] = Object.values(AcceptedDriftKind);

/**
 * Whether a JSON value is the accepted differences, as `IAcceptedSurfaceChange` records them, or
 * absent, as in an older record.
 *
 * @param value - the value, if there is one.
 * @returns the verdict.
 */
const isAcceptedChangesField = (value: JsonValue | undefined): boolean =>
  value === undefined ||
  (isJsonArray(value) &&
    value.every(
      (change) =>
        isJsonObject(change) &&
        typeof change.kind === 'string' &&
        acceptedDriftKinds.includes(change.kind) &&
        isTextField(change.path, false) &&
        isTextField(change.description, false),
    ));

/**
 * Whether parsed JSON is an adoption record as `AdoptionWorkspaceService.recordAdoption` writes it:
 * every field of `IAdoptionRecord`, at its type, so a truncated or edited record is refused rather
 * than read.
 *
 * @param value - the parsed file.
 * @returns the narrowing.
 */
export const isAdoptionRecord = (value: JsonValue): value is IJsonObject & IAdoptionRecord =>
  isJsonObject(value) &&
  isTextField(value.target, false) &&
  isTextField(value.integratedBranch, false) &&
  isTextField(value.forgeRepository, true) &&
  isIntegrationField(value.integration) &&
  isAcceptedChangesField(value.acceptedChanges);
