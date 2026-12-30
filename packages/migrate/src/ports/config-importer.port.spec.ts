import { createBootstrapModule } from '@stainlex/bootstrap';
import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createSourcePositionsModule, YamlEditService } from '@stainlex/source-positions';
import { describe, expect, expectTypeOf, it } from 'vitest';

import { AnnotationPlacement } from '../enums/annotation-placement.enum.js';
import { ImportFileChangeKind } from '../enums/import-file-change-kind.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import type { IAnnotationRule } from '../interfaces/i-annotation-rule.js';
import type { IImportContext } from '../interfaces/i-import-context.js';
import type { IImportDetectRequest } from '../interfaces/i-import-detect-request.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import { createImportPipelineParts } from '../importer.wiring.js';
import { exportCheckParts } from '../services/export-check-parts.spec-support.js';
import { PosixUndoShell } from '../services/posix.undo-shell.js';
import type { IConfigImporter } from './config-importer.port.js';

/** A source that is found when its marker directory is the start directory, and plans one move. */
class FakeConfigImporter implements IConfigImporter {
  readonly source = ImportSource.fern;

  readonly isConfigComplete = true;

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
  isDirtyAllowed: false,
};

describe('IConfigImporter', () => {
  it('types an adapter: a synchronous detect and a plan that writes nothing', () => {
    expectTypeOf<IConfigImporter['detect']>().returns.toEqualTypeOf<IImportSourceMatch | null>();
    expectTypeOf<IConfigImporter['plan']>().returns.toEqualTypeOf<Promise<IImportPlan>>();
    expectTypeOf<FakeConfigImporter>().toExtend<IConfigImporter>();
  });

  it('types an annotation rule that declares the config keys it may write', () => {
    const rule: IAnnotationRule = {
      extensionName: 'x-fern-sdk-group-name',
      placement: AnnotationPlacement.operation,
      configKeys: ['resources.$resource.methods.$method_name'],
      convert: (value) =>
        typeof value === 'string'
          ? [{ keyPath: ['resources', value, 'methods', 'list'], value: 'get /pets' }]
          : [],
    };

    expectTypeOf<IAnnotationRule['configKeys']>().toEqualTypeOf<readonly string[]>();
    expect(rule.configKeys).toEqual(['resources.$resource.methods.$method_name']);
    expect(
      rule.convert('pets', '/paths/~1pets/get', new DiagnosticCollector(diagnosticCatalogue)),
    ).toEqual([{ keyPath: ['resources', 'pets', 'methods', 'list'], value: 'get /pets' }]);
  });

  it('runs a fake adapter through detect and plan', async () => {
    const importer: IConfigImporter = new FakeConfigImporter();
    const match = importer.detect({ startDirectory: '/repo' });

    expect(importer.detect({ startDirectory: '/elsewhere' })).toBeNull();
    expect(match?.source).toBe(ImportSource.fern);
    if (match === null) {
      return;
    }
    const plan = await importer.plan(match, context, new DiagnosticCollector(diagnosticCatalogue));
    expect(plan.configText).toBe('organization:\n  name: acme\n');
    expect(plan.fileChanges[0]?.kind).toBe(ImportFileChangeKind.move);
  });

  it('registers the Stainless, Fern, Speakeasy and Mintlify importers', () => {
    const { yamlSourceService } = createSourcePositionsModule();
    const configModule = createConfigModule(yamlSourceService);
    const openapiModule = createOpenapiModule(
      yamlSourceService,
      new NodeRemoteDocumentFetcher(null),
    );
    const { configImporters } = createImportPipelineParts({
      configModule,
      gitRepositoryService: exportCheckParts.gitRepositoryService,
      yamlSourceService,
      specLoaderService: openapiModule.specLoaderService,
      transformTargetService: openapiModule.transformTargetService,
      bootstrapModule: createBootstrapModule(
        openapiModule.specPointerService,
        configModule.editionService,
        new YamlEditService(),
        new ModelNamingService(),
      ),
      undoShell: new PosixUndoShell(),
      isClientOptionNameFree: () => true,
      sdkNameRules: {
        isClientNameWritable: () => true,
        isPackageNameWritable: () => true,
        isModelNameFree: () => true,
      },
    });

    expect(configImporters.map(({ source }) => source)).toEqual([
      ImportSource.stainless,
      ImportSource.fern,
      ImportSource.speakeasy,
      ImportSource.mintlify,
    ]);
  });
});
