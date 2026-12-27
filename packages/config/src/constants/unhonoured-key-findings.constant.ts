import type { IKeyOwnershipEntry } from '../interfaces/i-key-ownership-entry.js';
import type { INotYetHonouredOutcome } from '../interfaces/i-not-yet-honoured-outcome.js';
import type { IUnhonouredKeyFinding } from '../interfaces/i-unhonoured-key-finding.js';

/** The config lines that enable the OpenAPI target, which `Docs/OpenApiTargetMissing` gives. */
const openapiTargetLines = 'Add to the config:\ntargets:\n  openapi: {}';

/**
 * Builds the `Config/NotYetHonoured` finding of a documented key stainlex does not honour.
 *
 * @param keyPath - the key.
 * @param owner - the feature that owns it.
 * @param outcome - its severity and reason (F2's tiers).
 * @returns the finding.
 */
export const toNotYetHonouredFinding = (
  keyPath: string,
  owner: IKeyOwnershipEntry,
  outcome: INotYetHonouredOutcome,
): IUnhonouredKeyFinding => ({
  code: 'Config/NotYetHonoured',
  severity: outcome.severity,
  message: `${keyPath} is not honoured yet; ${outcome.reason}.`,
  fix: null,
  detail: `Owner: ${owner.feature}, phase ${owner.phase}.`,
});

/**
 * Builds the `Docs/OpenApiTargetMissing` finding of a key that only changes the published spec, in a
 * config that does not enable the target writing it (F32, F36, M20 task 1547).
 *
 * @param keyPath - the key.
 * @param outcome - its severity (F2's tiers).
 * @returns the finding, whose detail gives the lines that enable the target.
 */
export const toOpenApiTargetMissingFinding = (
  keyPath: string,
  outcome: INotYetHonouredOutcome,
): IUnhonouredKeyFinding => ({
  code: 'Docs/OpenApiTargetMissing',
  severity: outcome.severity,
  message: `${keyPath} changes the published OpenAPI spec, which only the openapi target writes, and that target is not enabled.`,
  fix: 'Enable targets.openapi, or remove the key.',
  detail: openapiTargetLines,
});
