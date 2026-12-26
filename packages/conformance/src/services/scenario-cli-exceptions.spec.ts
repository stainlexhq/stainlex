import { fileURLToPath } from 'node:url';

import { createSourcePositionsModule } from '@stainlex/source-positions';
import { beforeAll, describe, expect, it } from 'vitest';

import { createConformanceModule } from '../conformance.module.js';
import { cliMissingOptions } from '../constants/cli-missing-option.constant.js';
import { CallMode } from '../enums/call-mode.enum.js';
import { ContractRow } from '../enums/contract-row.enum.js';
import { TargetExceptionKind } from '../enums/target-exception-kind.enum.js';
import type { ILoadedScenario } from '../interfaces/i-loaded-scenario.js';
import type { ITargetException } from '../interfaces/i-target-exception.js';

const shippedScenariosRoot = fileURLToPath(new URL('../../scenarios/', import.meta.url));
const shippedFixturesRoot = fileURLToPath(new URL('../../fixtures/', import.meta.url));

/** The call modes that need an object kept between two calls, which no command line has. */
const inexpressibleModes: readonly CallMode[] = [CallMode.concurrent, CallMode.pages];

/** The scenarios that ask for an option F30 does not name. */
const missingOptionScenarioIds = cliMissingOptions.flatMap(({ scenarioIds }) => scenarioIds);

/** What a scenario's client and calls ask for that the CLI has no option for. */
const missingOptionNames: readonly string[] = [
  'headers',
  'idempotency_key',
  'max_retries',
  'timeout',
];

/** Whether a scenario asks for an option the CLI does not have, or a request or a mode it cannot name. */
const asksForMissingOption = ({ scenario: { calls, client } }: ILoadedScenario): boolean =>
  [client.options ?? {}, ...calls.map(({ requestOptions }) => requestOptions ?? {})].some(
    (options) => missingOptionNames.some((name) => Object.hasOwn(options, name)),
  ) ||
  // The client's own verb helpers, `post` and the like, send a request the spec does not describe.
  calls.some(({ args, target }) => !target.includes('.') || args?.stream === false);

/** The CLI's exceptions of one scenario. */
const listCliExceptions = ({ scenario }: ILoadedScenario): ITargetException[] =>
  scenario.targetExceptions.filter(({ target }) => target === 'cli');

/** Whether no command line can do what a scenario does: it needs a browser, or an object kept between calls. */
const isInexpressible = ({ scenario: { calls, client } }: ILoadedScenario): boolean =>
  client.browserLike === true ||
  calls.some(({ browser, mode }) => browser === true || inexpressibleModes.includes(mode));

describe("the CLI's exceptions of the shipped scenarios (M10 task 819)", () => {
  let scenarios: ILoadedScenario[];

  beforeAll(async () => {
    const { scenarioLoaderService } = createConformanceModule(
      createSourcePositionsModule().yamlSourceService,
      // This spec runs no driver; a scenario run would reject.
      { run: () => Promise.reject(new Error('this spec runs no driver')) },
    );
    const loaded = await scenarioLoaderService.loadAll(
      shippedScenariosRoot,
      shippedFixturesRoot,
      new Map([
        ['cli', { buildVariants: ['v1', 'v2'], runVariants: ['default'] }],
        ['go', { buildVariants: ['v1', 'v2'], runVariants: ['default'] }],
      ]),
    );
    // The `mcp` row has reasons of its own (`scenario-mcp-exceptions.spec.ts`).
    scenarios = loaded.filter(({ row }) => row !== ContractRow.mcp);
  });

  it('gives every N/A scenario a reason', () => {
    const exceptions = scenarios.flatMap(listCliExceptions);

    expect(exceptions).toHaveLength(17);
  });

  it('gives a scenario that no command line can express a reason that holds for every CLI', () => {
    const exceptions = scenarios.filter(isInexpressible).flatMap(listCliExceptions);

    expect(exceptions).toHaveLength(9);
    for (const { buildVariant, kind, reason } of exceptions) {
      expect(kind).toBe(TargetExceptionKind.notApplicable);
      // The reason holds for every CLI, on both surfaces: it is never that ours lacks something.
      expect(buildVariant).toBeUndefined();
      expect(reason).toMatch(/\ba command\b|\ba command-line tool\b|\beach command\b/);
      expect(reason).not.toMatch(/\byet\b|\bno flag\b|not (written|built|supported)|today/i);
    }
  });

  it('names the missing option, exactly, for a scenario that asks for one (R71)', () => {
    const listed = scenarios.filter(({ id }) => missingOptionScenarioIds.includes(id));

    expect(listed).toHaveLength(missingOptionScenarioIds.length);
    for (const loaded of listed) {
      const [exception, ...others] = listCliExceptions(loaded);
      expect(others).toEqual([]);
      expect(exception?.kind).toBe(TargetExceptionKind.notApplicable);
      expect(exception?.reason).toMatch(
        /^(F30 names no option for .+|R46: a streaming command always streams)$/,
      );
      expect(asksForMissingOption(loaded), loaded.id).toBe(true);
    }
  });

  it('marks no other scenario N/A', () => {
    const toKeys = (loaded: readonly ILoadedScenario[]): string[] =>
      loaded.map(({ id, row }) => `${row}/${id}`);

    expect(toKeys(scenarios.filter((loaded) => listCliExceptions(loaded).length > 0))).toEqual(
      toKeys(
        scenarios.filter(
          (loaded) => isInexpressible(loaded) || missingOptionScenarioIds.includes(loaded.id),
        ),
      ),
    );
  });
});
