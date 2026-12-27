import {
  DiagnosticCollector,
  diagnosticCatalogue,
  PipelineStoppedException,
} from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { ImportSource } from '../enums/import-source.enum.js';
import { ImportSourceNotFoundException } from '../exceptions/import-source-not-found.exception.js';
import type { IImportDetectionRequest } from '../interfaces/i-import-detection-request.js';
import type { IImportPlan } from '../interfaces/i-import-plan.js';
import type { IImportSourceMatch } from '../interfaces/i-import-source-match.js';
import type { IConfigImporter } from '../ports/config-importer.port.js';
import { ImportDetectionService } from './import-detection.service.js';

/** An importer that finds its source when `isPresent` and plans nothing. */
class StubImporter implements IConfigImporter {
  readonly isConfigComplete = true;

  constructor(
    readonly source: ImportSource,
    private readonly marker: string,
    private readonly isPresent: boolean,
  ) {}

  detect(): IImportSourceMatch | null {
    if (!this.isPresent) {
      return null;
    }
    return {
      source: this.source,
      rootDirectory: '/repo',
      markerPaths: [`/repo/${this.marker}`],
      specPaths: [],
      apiNames: [],
    };
  }

  plan(): Promise<IImportPlan> {
    return Promise.reject(new Error('not planned in detection'));
  }
}

const request: IImportDetectionRequest = {
  startDirectory: '/repo',
  from: null,
  isStainlexConfigPresent: false,
};

/** Builds the service over a Stainless and a Fern importer, each present or not. */
function detection(isStainlessPresent: boolean, isFernPresent: boolean): ImportDetectionService {
  return new ImportDetectionService([
    new StubImporter(ImportSource.stainless, 'stainless.yml', isStainlessPresent),
    new StubImporter(ImportSource.fern, 'fern/fern.config.json', isFernPresent),
  ]);
}

/** A fresh collector. */
function collector(): DiagnosticCollector {
  return new DiagnosticCollector(diagnosticCatalogue);
}

describe('ImportDetectionService', () => {
  it('finds no source', () => {
    expect(detection(false, false).detect(request, collector())).toBeNull();
  });

  it('finds the one source present', () => {
    expect(detection(false, true).detect(request, collector())?.source).toBe(ImportSource.fern);
  });

  it('stops with Import/AmbiguousSource when two sources are present, listing their markers', () => {
    const findings = collector();

    expect(() => detection(true, true).detect(request, findings)).toThrow(PipelineStoppedException);
    expect(findings.list()).toEqual([
      expect.objectContaining({
        code: 'Import/AmbiguousSource',
        message: expect.stringContaining(
          '--from stainless (found stainless.yml); --from fern (found fern/fern.config.json)',
        ) as string,
        fix: 'Pass --from <source>, one of: stainless, fern.',
      }),
    ]);
  });

  it('picks the source --from names among two', () => {
    const picked = detection(true, true).detect(
      { ...request, from: ImportSource.fern },
      collector(),
    );

    expect(picked?.source).toBe(ImportSource.fern);
  });

  it('refuses --from naming an absent source as a usage error', () => {
    const run = (): unknown =>
      detection(true, false).detect({ ...request, from: ImportSource.fern }, collector());

    expect(run).toThrow(ImportSourceNotFoundException);
    expect(run).toThrow(expect.objectContaining({ exitCode: 2 }) as Error);
  });

  it('refuses --from naming a source no importer is registered for', () => {
    const run = (): unknown =>
      detection(true, true).detect({ ...request, from: ImportSource.mintlify }, collector());

    expect(run).toThrow(ImportSourceNotFoundException);
  });

  it('ignores a foreign source when stainlex.yml exists', () => {
    const present = { ...request, isStainlexConfigPresent: true };

    expect(detection(false, true).detect(present, collector())).toBeNull();
    expect(detection(true, true).detect(present, collector())?.source).toBe(ImportSource.stainless);
  });

  it('still previews a foreign source --from names beside stainlex.yml', () => {
    const picked = detection(false, true).detect(
      { ...request, isStainlexConfigPresent: true, from: ImportSource.fern },
      collector(),
    );

    expect(picked?.source).toBe(ImportSource.fern);
  });
});
