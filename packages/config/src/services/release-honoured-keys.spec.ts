import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createConfigModule } from '../config.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/config/', import.meta.url),
);
const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);

/** Reports one fixture with typescript and python both enabled and shipped, as `[code, keyPath]`. */
function reportReleaseFixture(fixtureName: string): Array<Array<string | undefined>> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(
    join(fixtureDirectory, fixtureName),
    collector,
  );
  configModule.unhonouredKeyReportService.report({
    document,
    enabledTargets: ['typescript', 'python'],
    shippedTargets: ['typescript', 'python'],
    collector,
  });
  return collector
    .list()
    .map((diagnostic) => [diagnostic.code, diagnostic.location.config?.keyPath]);
}

describe('the release keys the action release mode reads (F38, F39, M6 tasks 575, 576 and 591)', () => {
  it('raises nothing for codeflow.reviewers, publish.release.prerelease and publish.github.release_assets in both entry forms', () => {
    expect(reportReleaseFixture('release-honoured-keys.yml')).toEqual([]);
  });

  it('raises nothing for targets.typescript.publish.release.branch: every release-branch reader resolves it (M6-H)', () => {
    expect(reportReleaseFixture('release-branch-key.yml')).toEqual([]);
  });
});
