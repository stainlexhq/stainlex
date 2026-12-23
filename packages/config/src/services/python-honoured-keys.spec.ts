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

/** Reports one fixture with typescript and python both enabled and shipped, as `[code, severity, keyPath]`. */
function reportPythonFixture(fixtureName: string): Array<Array<string | undefined>> {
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
    .map((diagnostic) => [
      diagnostic.code,
      diagnostic.severity,
      diagnostic.location.config?.keyPath,
    ]);
}

describe('the Python config keys stainlex honours (F22, M5a task 430)', () => {
  it('raises nothing for package_name, project_name, use_uv, python_version_range, license_classifier, sort_schema_properties, the http limits, standardwebhooks_extra_name and raw_streaming_response', () => {
    expect(reportPythonFixture('python-honoured-keys.yml')).toEqual([]);
  });

  it('reports use_eager_iterables and websockets_extra_name as errors, because they would change the Python output', () => {
    expect(reportPythonFixture('python-unhonoured-keys.yml')).toEqual([
      [
        'Config/NotYetHonoured',
        DiagnosticSeverity.error,
        'targets.python.options.use_eager_iterables',
      ],
      [
        'Config/NotYetHonoured',
        DiagnosticSeverity.error,
        'targets.python.options.websockets_extra_name',
      ],
    ]);
  });
});
