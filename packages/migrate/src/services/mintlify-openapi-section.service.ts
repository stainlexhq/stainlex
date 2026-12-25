import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';

import { type IJsonObject, isJsonObject, isJsonValue, toPosixPath } from '@stainlex/config';
import { type DiagnosticCollector, DiagnosticSeverity } from '@stainlex/diagnostics';
import type { YamlSourceService } from '@stainlex/source-positions';

import { codeSampleLanguageNames } from '../constants/code-sample-language-names.constant.js';
import { importDiagnosticCodes } from '../constants/import-diagnostic-codes.constant.js';
import type { IMintlifyProject } from '../interfaces/i-mintlify-project.js';
import type { IMintlifySpecScan } from '../interfaces/i-mintlify-spec-scan.js';
import { reportImportFinding, reportNotImported, reportPartialMapping } from './import-finding.js';
import type { OverlayTransformService } from './overlay-transform.service.js';

/** The operation keys of a Path Item. */
const verbs: readonly string[] = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
];
const mintlifyReference =
  'https://www.mintlify.com/docs/organize/settings-api (retrieved 2026-12-24)';

/**
 * Builds the `openapi` section of an imported Mintlify project: the overlays as transforms, the
 * Mintlify sample switch, and the example languages (M19 task 1521, from Mintlify's map §1).
 *
 * @remarks
 * A hand-written `x-codeSamples` in the spec is `Import/PartialMapping` until the maintainer rules
 * whether it feeds generated snippets (open question, m8 challenge item 5); `x-mint` is docs-only.
 */
export class MintlifyOpenapiSectionService {
  /**
   * @param yamlSourceService - parses the overlays and the spec.
   * @param overlayTransformService - translates each overlay's actions.
   */
  public constructor(
    private readonly yamlSourceService: YamlSourceService,
    private readonly overlayTransformService: OverlayTransformService,
  ) {}

  /**
   * Builds the section.
   *
   * @param rootDirectory - the project directory, absolute; Mintlify paths are relative to it.
   * @param project - what the file holds.
   * @param specPath - the spec the plan reads, absolute, or `null` when none was chosen.
   * @param collector - receives the findings.
   * @returns the `openapi` mapping, empty when the file has no `api` block.
   */
  public async build(
    rootDirectory: string,
    project: IMintlifyProject,
    specPath: string | null,
    collector: DiagnosticCollector,
  ): Promise<IJsonObject> {
    if (!project.hasApiBlock) {
      return {};
    }
    const specData = await this.loadSpec(specPath);
    const transforms = await this.translateOverlays(
      rootDirectory,
      project,
      specData ?? {},
      collector,
    );
    const languages = this.mapLanguages(project.exampleLanguages, collector);
    if (specData !== null) {
      this.reportSpecExtensions(specData, collector);
    }
    return {
      ...(transforms.length === 0 ? {} : { transforms }),
      code_samples: { mintlify: true },
      ...(languages === null ? {} : { code_sample_languages: languages }),
    };
  }

  /** Each local overlay as transforms, in order; a hosted or missing overlay is `Import/SpecNotLocal`. */
  private async translateOverlays(
    rootDirectory: string,
    project: IMintlifyProject,
    spec: IJsonObject,
    collector: DiagnosticCollector,
  ): Promise<readonly IJsonObject[]> {
    const transforms: IJsonObject[] = [];
    for (const source of project.overlaySources) {
      const path = resolve(rootDirectory, source.replace(/^\//, ''));
      if (/^https?:\/\//.test(source) || !existsSync(path)) {
        reportImportFinding(collector, {
          code: importDiagnosticCodes.specNotLocal,
          severity: DiagnosticSeverity.error,
          message: `The overlay ${source} is hosted or missing, so it is not translated.`,
          fix: 'Put the overlay file in the repository and re-run.',
          reason: mintlifyReference,
        });
        continue;
      }
      const overlay = this.yamlSourceService.parse(toPosixPath(path), await readFile(path));
      transforms.push(
        ...this.overlayTransformService.translate(
          { overlay, displayPath: toPosixPath(relative(rootDirectory, path)), spec },
          collector,
        ),
      );
    }
    return transforms;
  }

  /** `api.examples.languages` as the language map; names with no stainlex language get one Note. */
  private mapLanguages(
    names: readonly string[],
    collector: DiagnosticCollector,
  ): IJsonObject | null {
    const mapped = names.filter((name) => Object.hasOwn(codeSampleLanguageNames, name));
    const unmapped = names.filter((name) => !mapped.includes(name));
    if (unmapped.length > 0) {
      reportNotImported(
        collector,
        `The Mintlify example languages ${unmapped.join(', ')} have no stainlex language, so they are not in openapi.code_sample_languages.`,
        'Add them to openapi.code_sample_languages by hand if stainlex writes samples for them.',
        `${mintlifyReference}; the language-name table is UNCONFIRMED.`,
      );
    }
    const entries = mapped
      .map((name): [string, boolean] => [codeSampleLanguageNames[name] ?? name, true])
      .sort(([left], [right]) => left.localeCompare(right));
    return entries.length === 0 ? null : Object.fromEntries(entries);
  }

  /** Reports `x-mint` (docs-only Note) and hand-written `x-codeSamples` (`Import/PartialMapping`) on operations. */
  private reportSpecExtensions(specData: IJsonObject, collector: DiagnosticCollector): void {
    const scan = this.scanSpec(specData);
    if (scan.mintOperations > 0) {
      reportNotImported(
        collector,
        `${String(scan.mintOperations)} operations carry x-mint page settings, which only change the Mintlify site.`,
        'Nothing to do: they stay in the spec for Mintlify.',
        `${mintlifyReference}; x-mint is docs-only.`,
      );
    }
    if (scan.codeSampleOperations > 0) {
      reportPartialMapping(
        collector,
        `${String(scan.codeSampleOperations)} operations carry hand-written x-codeSamples, which stay in the spec; stainlex writes its own samples beside them.`,
        'Check the published spec; whether hand-written samples feed generated snippets is an open maintainer ruling.',
        'UNCONFIRMED merge order (m8 challenge item 5).',
      );
    }
  }

  /**
   * The spec's data, or `null` when none was chosen or the file is missing; a spec that is not a
   * mapping reads as empty, since the loader reports it later.
   */
  private async loadSpec(specPath: string | null): Promise<IJsonObject | null> {
    if (specPath === null || !existsSync(specPath)) {
      return null;
    }
    const { data } = this.yamlSourceService.parse(toPosixPath(specPath), await readFile(specPath));
    return isJsonValue(data) && isJsonObject(data) ? data : {};
  }

  /** Counts the operations carrying each extension. */
  private scanSpec(specData: IJsonObject): IMintlifySpecScan {
    const paths = isJsonObject(specData.paths) ? specData.paths : {};
    const operations = Object.values(paths)
      .filter(isJsonObject)
      .flatMap((item) => verbs.map((verb) => item[verb]).filter(isJsonObject));
    const carries =
      (name: string) =>
      (operation: IJsonObject): boolean =>
        Object.hasOwn(operation, name);
    return {
      mintOperations: operations.filter(carries('x-mint')).length,
      codeSampleOperations: operations.filter(
        (operation) => carries('x-codeSamples')(operation) || carries('x-code-samples')(operation),
      ).length,
    };
  }
}
