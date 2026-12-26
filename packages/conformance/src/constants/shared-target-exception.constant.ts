import type { ContractRow } from '../enums/contract-row.enum.js';
import type { IScenario } from '../interfaces/i-scenario.js';
import type { ITargetVariantNames } from '../interfaces/i-target-variant-names.js';
import { addCliMissingOptionExceptions } from './cli-missing-option.constant.js';
import { addMcpRowExceptions } from './mcp-row-exception.constant.js';

/**
 * Adds the exceptions that no scenario file writes out: the CLI's for an option it does not have
 * (`cliMissingOptions`), and those of the `mcp` row and target (`addMcpRowExceptions`).
 *
 * @param scenario - the scenario as its file writes it.
 * @param id - its id.
 * @param row - the row it lies in.
 * @param variantsByTarget - the variants of every target with a conformance driver.
 * @returns the scenario with those exceptions after its own.
 */
export const addSharedTargetExceptions = (
  scenario: IScenario,
  id: string,
  row: ContractRow,
  variantsByTarget: ReadonlyMap<string, ITargetVariantNames>,
): IScenario =>
  addMcpRowExceptions(addCliMissingOptionExceptions(scenario, id), row, variantsByTarget);
