import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createConformanceModule } from '../conformance.module.js';

const shippedScenariosRoot = fileURLToPath(new URL('../../scenarios/', import.meta.url));
const shippedFixturesRoot = fileURLToPath(new URL('../../fixtures/', import.meta.url));
const { yamlSourceService } = createSourcePositionsModule();
const { scenarioLoaderService } = createConformanceModule(
  yamlSourceService,
  // This spec runs no driver; a scenario run would reject.
  { run: () => Promise.reject(new Error('this spec runs no driver')) },
);

describe('the pagination scenarios and their fixtures (M18 task 1381)', () => {
  it('gives every f13 scenario a fixture holding only its own scheme', async () => {
    const loaded = await scenarioLoaderService.loadAll(
      shippedScenariosRoot,
      shippedFixturesRoot,
      new Map([['typescript', { buildVariants: ['default'], runVariants: ['default'] }]]),
    );
    const paginationScenarios = loaded.filter(({ id }) => id.startsWith('f13-'));

    expect(paginationScenarios.length).toBeGreaterThan(0);
    for (const { id, scenario } of paginationScenarios) {
      const configPath = join(shippedFixturesRoot, scenario.fixture, 'stainless.yml');
      const { data } = yamlSourceService.parse(configPath, readFileSync(configPath));

      // One scheme, so a target that refuses another kind never refuses this scenario's build.
      expect(data, `${id} on ${scenario.fixture}`).toHaveProperty(['pagination', 'length'], 1);
    }
  });
});
