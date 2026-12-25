import { existsSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';

import { type IJsonObject, isJsonObject, isJsonValue, toPosixPath } from '@stainlex/config';
import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { IParsedYaml, YamlSourceService } from '@stainlex/source-positions';

import { importStandardFixes } from '../constants/import-standard-fixes.constant.js';
import type { IFernOverlayRequest } from '../interfaces/i-fern-overlay-request.js';
import type { IFernSpecSource } from '../interfaces/i-fern-spec-source.js';
import { reportMissingValue, reportPartialMappingAt } from './import-finding.js';
import type { OverlayTransformService } from './overlay-transform.service.js';

const fernOverridesSource =
  'Fern overrides and overlays (https://buildwithfern.com/learn/api-definitions/openapi/overrides, retrieved 2026-12-24)';

/**
 * Turns a Fern spec's override and overlay files into `openapi.transforms` entries (M19 task 1517,
 * from-fern �3).
 *
 * @remarks
 * An override file is a partial OpenAPI document merged over the spec, so it becomes one `merge`
 * transform at `$` (UNCONFIRMED: that stainlex's `merge` and Fern's override merge treat arrays
 * alike). An overlay goes through `OverlayTransformService` (task 1512). A missing file or an
 * override that is not a mapping is a finding, never silently skipped (P1).
 */
export class FernSpecTransformService {
  /**
   * @param yamlSourceService - parses the override and overlay files with positions.
   * @param overlayTransformService - translates an overlay's actions.
   */
  public constructor(
    private readonly yamlSourceService: YamlSourceService,
    private readonly overlayTransformService: OverlayTransformService,
  ) {}

  /** The spec's override files, as `merge` transforms at `$`, in the order Fern applies them. */
  public readOverrides(
    spec: IFernSpecSource | undefined,
    rootDirectory: string,
    collector: DiagnosticCollector,
  ): readonly IJsonObject[] {
    return (spec?.overrides ?? []).flatMap((path) => {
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
      return [{ command: 'merge', reason: displayPath, args: { target: '$', value } }];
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
