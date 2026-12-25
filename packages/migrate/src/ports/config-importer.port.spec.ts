import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportDetectRequest } from '../interfaces/i-import-detect-request.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import { createMigrateModule } from '../migrate.module.js';
import { exportCheckParts } from '../services/export-check-parts.spec-support.js';
import { createParityModuleParts } from '../services/parity-runner.spec-support.js';
import type { IConfigImporter } from './config-importer.port.js';

/** A source that is found when its marker directory is the start directory, and plans one move. */
class FakeConfigImporter implements IConfigImporter {
  readonly source = ImportSource.fern;

  detect(request: IImportDetectRequest): IImportSourceMatch | null {
    if (request.startDirectory !== '/repo') {
      return null;
    }
    return {
      source: this.source,
      rootDirectory: request.startDirectory,
      markerPaths: ['/repo/fern/fern.config.json'],
      specPaths: ['/repo/openapi.yml'],
      apiNames: ['api'],
    };
  }

  plan(
    match: IImportSourceMatch,
    context: IImportContext,
    collector: DiagnosticCollector,
  ): Promise<IImportPlan> {
    expect(collector.list()).toEqual([]);
    return Promise.resolve({
      configPath: `${match.rootDirectory}/stainlex.yml`,
      configText: `organization:\n  name: ${context.org ?? 'acme'}\n`,
      workspaceFile: null,
      workspaceFilePath: null,
      fileChanges: [
        {
          kind: ImportFileChangeKind.move,
          path: `${match.rootDirectory}/a.yml`,
          destination: `${match.rootDirectory}/b.yml`,
          text: null,
        },
      ],
      checklist: [{ location: 'repository settings', action: 'Delete the FERN_TOKEN secret.' }],
    });
  }
}

const context: IImportContext = {
  startDirectory: '/repo',
  apiName: null,
  targets: [],
  org: 'acme',
  specOverrides: [],
  isForced: false,
};

describe('IConfigImporter', () => {
  it('types an adapter: a synchronous detect and a plan that writes nothing', () => {
    expectTypeOf<IConfigImporter['detect']>().returns.toEqualTypeOf<IImportSourceMatch | null>();
    expectTypeOf<IConfigImporter['plan']>().returns.toEqualTypeOf<Promise<IImportPlan>>();
    expectTypeOf<FakeConfigImporter>().toExtend<IConfigImporter>();
  });

  it('runs a fake adapter through detect and plan', async () => {
    const importer: IConfigImporter = new FakeConfigImporter();
    const match = importer.detect({ startDirectory: '/repo' });

    expect(importer.detect({ startDirectory: '/elsewhere' })).toBeNull();
    expect(match?.source).toBe(ImportSource.fern);
    if (match === null) {
      return;
    }
    const plan = await importer.plan(
      match,
      context,
      new DiagnosticCollector(diagnosticCatalogue),
    );
    expect(plan.configText).toBe('organization:\n  name: acme\n');
    expect(plan.fileChanges[0]?.kind).toBe(ImportFileChangeKind.move);
  });

  it('registers the Mintlify importer', () => {
    const { configImporters } = createMigrateModule(
      createConfigModule(createSourcePositionsModule().yamlSourceService),
      exportCheckParts,
      { now: (): Date => new Date(0) },
      createParityModuleParts(),
    );

    expect(configImporters.map(({ source }) => source)).toEqual([ImportSource.mintlify]);
  });
});
