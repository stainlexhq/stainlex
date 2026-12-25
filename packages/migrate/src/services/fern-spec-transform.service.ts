import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';

import { type IJsonObject, isJsonObject, isJsonValue, toPosixPath } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { IParsedYaml, YamlSourceService } from '@stainlex/source-positions';

import { importStandardFixes } from '../constants/import-standard-fixes.constant.js';
import type { IFernOverlayRequest } from '../interfaces/i-fern-overlay-request.js';
import type { IFernOverrideTarget } from '../interfaces/i-fern-override-target.js';
import type { IFernSpecSource } from '../interfaces/i-fern-spec-source.js';
import { reportMissingValue, reportPartialMappingAt } from './import-finding.js';
import type { OverlayTransformService } from './overlay-transform.service.js';
import type { RootMergeTransformService } from './root-merge-transform.service.js';

const fernOverridesSource =
  'Fern overrides and overlays (https://buildwithfern.com/learn/api-definitions/openapi/overrides, retrieved 2026-12-24)';

/**
 * Turns a Fern spec's override and overlay files into `openapi.transforms` entries (M19 task 1517,
 * from-fern �3).
 *
 * @remarks
 * An override file is a partial OpenAPI document merged over the spec, so it becomes one transform per
 * root key (`RootMergeTransformService`; UNCONFIRMED: that stainlex's `merge` and Fern's override merge
 * treat arrays alike). An overlay goes through `OverlayTransformService` (task 1512). A missing file or an
 * override that is not a mapping is a finding, never silently skipped (P1).
 */
export class FernSpecTransformService {
  /**
   * @param yamlSourceService - parses the override and overlay files with positions.
   * @param overlayTransformService - translates an overlay's actions.
   * @param rootMergeTransformService - writes an override as transforms on the root's keys.
   */
  public constructor(
    private readonly yamlSourceService: YamlSourceService,
    private readonly overlayTransformService: OverlayTransformService,
    private readonly rootMergeTransformService: RootMergeTransformService,
  ) {}

  /**
   * The spec's override files as transforms, in the order Fern applies them.
   *
   * @param specSource - the spec's entry in the Fern config.
   * @param overrideTarget - the project root, and the spec the overrides apply to.
   * @param collector - receives a finding for a missing or unusable file.
   * @returns the transforms.
   */
  public readOverrides(
    specSource: IFernSpecSource | undefined,
    { rootDirectory, document }: IFernOverrideTarget,
    collector: DiagnosticCollector,
  ): readonly IJsonObject[] {
    let root = document;
    return (specSource?.overrides ?? []).flatMap((path) => {
      const override = this.parseFile(path, collector);
      const displayPath = toPosixPath(relative(rootDirectory, path));
      const value = override !== null && isJsonValue(override.data) ? override.data : null;
      if (override === null) {
        return [];
      }
      if (value === null || !isJsonObject(value)) {
        reportPartialMappingAt(
          collector,
          {
            message: `The override file ${displayPath} is not a mapping, so it is not applied`,
            fix: importStandardFixes.partialMapping,
            reason: fernOverridesSource,
          },
          { file: path, line: null },
        );
        return [];
      }
      const transforms = this.rootMergeTransformService.split(root, value, displayPath);
      root = this.rootMergeTransformService.merge(root, value);
      return transforms;
    });
  }

  /**
   * The spec's overlay files, as transforms; Fern applies them after the overrides
   * (https://buildwithfern.com/learn/api-definitions/openapi/overlays, retrieved 2026-12-24), so
   * their targets are read against the spec with the overrides applied.
   */
  public readOverlays(
    request: IFernOverlayRequest,
    spec: IJsonObject,
    collector: DiagnosticCollector,
  ): readonly IJsonObject[] {
    return (request.specSource?.overlays ?? []).flatMap((path) => {
      const overlay = this.parseFile(path, collector);
      return overlay === null
        ? []
        : this.overlayTransformService.translate(
            {
              overlay,
              displayPath: toPosixPath(relative(request.rootDirectory, path)),
              spec,
            },
            collector,
          );
    });
  }

  /** A YAML or JSON file parsed with positions, or `null` (with `Import/MissingValue`) when it is absent. */
  private parseFile(path: string, collector: DiagnosticCollector): IParsedYaml | null {
    if (!existsSync(path)) {
      reportMissingValue(
        collector,
        {
          message: `The override or overlay file ${path} does not exist`,
          fix: 'Restore the file, or remove it from the Fern config, and re-run.',
          reason: fernOverridesSource,
        },
        { file: path, line: null },
      );
      return null;
    }
    return this.yamlSourceService.parse(path, new TextEncoder().encode(readFileSync(path, 'utf8')));
  }
}
