import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, it } from 'vitest';

import { createConfigModule } from '../config.module.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/config/', import.meta.url),
);
const configModule = createConfigModule(createSourcePositionsModule().yamlSourceService);

/** Reports one fixture with go enabled and shipped, as `[code, severity, keyPath]`. */
function reportGoFixture(fixtureName: string): Array<Array<string | undefined>> {
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const document = configModule.configLoaderService.load(
    join(fixtureDirectory, fixtureName),
    collector,
  );
  configModule.unhonouredKeyReportService.report({
    document,
    enabledTargets: ['go'],
    shippedTargets: ['go'],
    collector,
  });
  return collector
    .list()
    .map((diagnostic) => [
      diagnostic.code,
      diagnostic.severity,
      diagnostic.location.config?.keyPath,
    ]);
}

describe('the Go config keys stainlex honours (F23, M5b task 460)', () => {
  it('raises nothing for client_name, nor for union_property_getters and path_param_encoding set to their documented default', () => {
    expect(reportGoFixture('go-default-valued-keys.yml')).toEqual([]);
  });

  it('reports the four design §3.2 options as errors once set off their default, and the two with no documented default whenever set', () => {
    expect(reportGoFixture('go-unhonoured-keys.yml')).toEqual([
      [
        'Config/NotYetHonoured',
        DiagnosticSeverity.error,
        'targets.go.options.union_property_getters',
      ],
      ['Config/NotYetHonoured', DiagnosticSeverity.error, 'targets.go.options.subtle_union_naming'],
      [
        'Config/NotYetHonoured',
        DiagnosticSeverity.error,
        'targets.go.options.remove_params_suffix',
      ],
      ['Config/NotYetHonoured', DiagnosticSeverity.error, 'targets.go.options.path_param_encoding'],
    ]);
  });
});
