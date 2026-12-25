import { fileURLToPath } from 'node:url';

import { createSourcePositionsModule } from '@stainlex/source-positions';
import { beforeAll, describe, expect, it } from 'vitest';

import { createConformanceModule } from '../conformance.module.js';
import { CallMode } from '../enums/call-mode.enum.js';
import { TargetExceptionKind } from '../enums/target-exception-kind.enum.js';
import type { ILoadedScenario } from '../interfaces/i-loaded-scenario.js';
import type { ITargetException } from '../interfaces/i-target-exception.js';

const shippedScenariosRoot = fileURLToPath(new URL('../../scenarios/', import.meta.url));
const shippedFixturesRoot = fileURLToPath(new URL('../../fixtures/', import.meta.url));

/** The call modes that need an object kept between two calls, which no command line has. */
const inexpressibleModes: readonly CallMode[] = [CallMode.concurrent, CallMode.pages];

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
    scenarios = await scenarioLoaderService.loadAll(
      shippedScenariosRoot,
      shippedFixturesRoot,
      new Map([
        ['cli', { buildVariants: ['v1', 'v2'], runVariants: ['default'] }],
        ['go', { buildVariants: ['v1', 'v2'], runVariants: ['default'] }],
      ]),
    );
  });

  it('gives every N/A scenario a reason', () => {
    const exceptions = scenarios.flatMap(listCliExceptions);

    expect(exceptions).toHaveLength(9);
    for (const { buildVariant, kind, reason } of exceptions) {
      expect(kind).toBe(TargetExceptionKind.notApplicable);
      // The reason holds for every CLI, on both surfaces: it is never that ours lacks something.
      expect(buildVariant).toBeUndefined();
      expect(reason).toMatch(/\ba command\b|\ba command-line tool\b|\beach command\b/);
      expect(reason).not.toMatch(/\byet\b|\bno flag\b|not (written|built|supported)|today/i);
    }
  });

  it('marks no expressible scenario N/A', () => {
    const toKeys = (loaded: readonly ILoadedScenario[]): string[] =>
      loaded.map(({ id, row }) => `${row}/${id}`);

    expect(toKeys(scenarios.filter((loaded) => listCliExceptions(loaded).length > 0))).toEqual(
      toKeys(scenarios.filter(isInexpressible)),
    );
  });
});
