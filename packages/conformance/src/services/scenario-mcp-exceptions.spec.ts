import { fileURLToPath } from 'node:url';

import { createSourcePositionsModule } from '@stainlex/source-positions';
import { beforeAll, describe, expect, it } from 'vitest';

import { createConformanceModule } from '../conformance.module.js';
import { findTargetException } from '../constants/target-exception.constant.js';
import { ContractRow } from '../enums/contract-row.enum.js';
import { TargetExceptionKind } from '../enums/target-exception-kind.enum.js';
import type { ILoadedScenario } from '../interfaces/i-loaded-scenario.js';

const shippedScenariosRoot = fileURLToPath(new URL('../../scenarios/', import.meta.url));
const shippedFixturesRoot = fileURLToPath(new URL('../../fixtures/', import.meta.url));

/** The targets that run an SDK or a CLI. */
const otherTargets: readonly string[] = ['typescript', 'python', 'go', 'cli'];

describe('the `mcp` row and the `mcp` target (F31, M9 task 762)', () => {
  let scenarios: ILoadedScenario[];

  beforeAll(async () => {
    const { scenarioLoaderService } = createConformanceModule(
      createSourcePositionsModule().yamlSourceService,
      // This spec runs no driver; a scenario run would reject.
      { run: () => Promise.reject(new Error('this spec runs no driver')) },
    );
    const single = { buildVariants: ['default'], runVariants: ['default'] };
    const twoSurfaces = { buildVariants: ['v1', 'v2'], runVariants: ['default'] };
    scenarios = await scenarioLoaderService.loadAll(
      shippedScenariosRoot,
      shippedFixturesRoot,
      new Map([
        ['typescript', single],
        ['python', { buildVariants: ['default'], runVariants: ['sync', 'async'] }],
        ['go', twoSurfaces],
        ['cli', twoSurfaces],
        ['mcp', { buildVariants: ['mcp'], runVariants: ['stdio', 'http'] }],
      ]),
    );
  });

  it('gives every other target a reason not to run a scenario of the row', () => {
    const mcpScenarios = scenarios.filter(({ row }) => row === ContractRow.mcp);

    expect(mcpScenarios.length).toBeGreaterThan(0);
    for (const { scenario } of mcpScenarios) {
      for (const target of otherTargets) {
        expect(findTargetException(scenario, target, undefined, undefined)).toMatchObject({
          kind: TargetExceptionKind.notApplicable,
          reason: expect.stringContaining('the generated MCP server') as string,
        });
      }
    }
  });

  it('gives the mcp target a reason not to run a scenario of another row', () => {
    for (const { id, row, scenario } of scenarios.filter(({ row }) => row !== ContractRow.mcp)) {
      expect(
        findTargetException(scenario, 'mcp', undefined, undefined),
        `${row}/${id}`,
      ).toMatchObject({
        kind: TargetExceptionKind.notApplicable,
        reason: expect.stringContaining('the SDK itself') as string,
      });
    }
  });
});
