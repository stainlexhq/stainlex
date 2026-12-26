import { TargetExceptionKind } from '../enums/target-exception-kind.enum.js';
import type { ICliMissingOption } from '../interfaces/i-cli-missing-option.js';
import type { IScenario } from '../interfaces/i-scenario.js';

/**
 * What a scenario can ask of an SDK that a generated CLI has no option for, as Stainless's has none (F30;
 * ruling R71), each with the scenarios that ask it.
 *
 * @remarks
 * The one place these exceptions are kept, not the scenario files: when the CLI gains an option, removing
 * its entry here runs its scenarios again. What they check besides the option has a scenario of its own
 * that every target runs: `f16-status-every-attempt`, `f16-connection-refused`,
 * `f12-method-timeout-retried` and `f10-resource-header-default`.
 */
export const cliMissingOptions: readonly ICliMissingOption[] = [
  {
    reason: 'F30 names no option for the number of retries',
    scenarioIds: ['f12-acceptance-6', 'f12-zero-retries', 'f16-acceptance-1'],
  },
  {
    reason: 'F30 names no option for the timeout and the number of retries',
    scenarioIds: ['f16-acceptance-3'],
  },
  {
    reason: 'F30 names no option for a request header',
    scenarioIds: ['f10-resource-headers'],
  },
  {
    reason: 'F30 names no option for the idempotency key',
    scenarioIds: ['f12-caller-key'],
  },
  {
    reason: 'F30 names no option for an undocumented request',
    scenarioIds: ['f18-acceptance-2'],
  },
  {
    // On v1 the Go SDK refuses the fixture, so there the scenario follows that refusal.
    buildVariant: 'v2',
    reason: 'R46: a streaming command always streams',
    scenarioIds: ['f14-acceptance-4'],
  },
];

/**
 * Adds the CLI's exception to a scenario that asks for an option it does not have.
 *
 * @param scenario - the scenario as its file writes it.
 * @param scenarioId - the scenario's id.
 * @returns the scenario, with one more `notApplicable` exception when it is listed in `cliMissingOptions`.
 */
export const addCliMissingOptionExceptions = (
  scenario: IScenario,
  scenarioId: string,
): IScenario => ({
  ...scenario,
  targetExceptions: [
    ...scenario.targetExceptions,
    ...cliMissingOptions
      .filter(({ scenarioIds }) => scenarioIds.includes(scenarioId))
      .map(({ buildVariant, reason }) => ({
        target: 'cli',
        kind: TargetExceptionKind.notApplicable,
        ...(buildVariant === undefined ? {} : { buildVariant }),
        owner: 'F30',
        reason,
      })),
  ],
});
