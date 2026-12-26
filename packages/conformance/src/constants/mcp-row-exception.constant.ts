import { ContractRow } from '../enums/contract-row.enum.js';
import { TargetExceptionKind } from '../enums/target-exception-kind.enum.js';
import type { IScenario } from '../interfaces/i-scenario.js';
import type { ITargetVariantNames } from '../interfaces/i-target-variant-names.js';

/** The target whose driver runs the generated MCP server (F31, D177). */
const mcpTarget = 'mcp';

/** Why no other target runs a scenario of the `mcp` row. */
const otherTargetReason =
  'it checks the generated MCP server, which is a package of the TypeScript SDK that the mcp target runs';

/** Why the `mcp` target runs no scenario of another row. */
const mcpTargetReason =
  'it checks the SDK itself, which the typescript target runs; the mcp row checks what the MCP server adds around it';

/**
 * Adds the exceptions that keep the `mcp` row to the `mcp` target, and that target to its row, each with its
 * reason (F31, M9 task 762).
 *
 * @remarks
 * The one place these exceptions are kept, not the scenario files, as with `cliMissingOptions`: a new scenario
 * needs none written out, and none is left out of a run without a reason.
 *
 * @param scenario - the scenario as its file writes it.
 * @param row - the row it lies in.
 * @param variantsByTarget - the variants of every target with a conformance driver.
 * @returns the scenario, with one more `notApplicable` exception for each target that does not run its row.
 */
export const addMcpRowExceptions = (
  scenario: IScenario,
  row: ContractRow,
  variantsByTarget: ReadonlyMap<string, ITargetVariantNames>,
): IScenario => ({
  ...scenario,
  targetExceptions: [
    ...scenario.targetExceptions,
    ...[...variantsByTarget.keys()]
      .filter((target) => (target === mcpTarget) !== (row === ContractRow.mcp))
      .map((target) => ({
        target,
        kind: TargetExceptionKind.notApplicable,
        owner: 'F31',
        reason: target === mcpTarget ? mcpTargetReason : otherTargetReason,
      })),
  ],
});
