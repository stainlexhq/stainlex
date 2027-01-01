import { runscopeConfirmNameAction } from '../constants/runscope-environment-names.constant.js';
import { runscopeExtractionSources } from '../constants/runscope-assertion-names.constant.js';
import { ExtractionSource } from '../enums/extraction-source.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IMonitorExtractionConfig } from '../interfaces/i-monitor-extraction-config.js';
import type { IRunscopeVariable } from '../interfaces/i-runscope-variable.js';
import type { ImportItemBuilderService } from './import-item-builder.service.js';
import type { RunscopePathMapperService } from './runscope-path-mapper.service.js';

/** Maps a Runscope step variable to an `extract` entry (mapping page section 4). */
export class RunscopeExtractionMapperService {
  /**
   * @param itemBuilder - builds the items.
   * @param pathMapper - maps the `property`.
   */
  constructor(
    private readonly itemBuilder: ImportItemBuilderService,
    private readonly pathMapper: RunscopePathMapperService,
  ) {}

  /**
   * Maps one extraction. The name becomes `as`; a missing or empty name, which nothing could read, is left out with
   * changes (fix round 1: the check still runs unedited); a source name not on the mapping page is `manual`, and an
   * UNCONFIRMED source is matched by its documented name with the assumption recorded.
   *
   * @param variable - the Runscope variable.
   * @param site - the variable's site.
   * @returns the extraction, or `null` when an item is `manual`.
   */
  mapExtraction(
    variable: IRunscopeVariable,
    site: IImportSite,
  ): IMappedValue<IMonitorExtractionConfig> {
    if (variable.name === null || variable.name === '') {
      return { value: null, items: [this.reportUnnamed(site)] };
    }
    const sourceAt = this.itemBuilder.child(site, 'source');
    const mapping = runscopeExtractionSources.get(variable.source);
    if (mapping === undefined) {
      const reason = `The extraction source "${variable.source}" is not on the mapping page.`;
      const action = 'Extract the value by hand, for example in a script.';
      return { value: null, items: [this.itemBuilder.manual(sourceAt, reason, action)] };
    }
    const sourceItem = mapping.confirmed
      ? this.itemBuilder.exact(
          sourceAt,
          `The source "${variable.source}" is from: ${mapping.target}.`,
        )
      : this.itemBuilder.exact(
          sourceAt,
          `The source "${variable.source}" is the documented name, not yet seen in a real Runscope export; matched to from: ${mapping.target}.`,
          runscopeConfirmNameAction,
        );
    const located = this.mapLocation(variable, mapping.target, site);
    const nameItem = this.itemBuilder.exact(
      this.itemBuilder.child(site, 'name'),
      `The variable is used as {{${variable.name}}}.`,
    );
    const items = [sourceItem, ...located.items, nameItem];
    if (this.itemBuilder.hasManual(items)) {
      return { value: null, items };
    }
    return { value: { from: mapping.target, ...located.value, as: variable.name }, items };
  }

  /** The finding for an extraction with no variable name: nothing could read it, so it is not written. */
  private reportUnnamed(site: IImportSite): IImportItem {
    return this.itemBuilder.withChanges(
      this.itemBuilder.child(site, 'name'),
      'The extraction has no variable name, so no step could read it; it is left out, and the check runs as before.',
    );
  }

  private mapLocation(
    variable: IRunscopeVariable,
    from: ExtractionSource,
    site: IImportSite,
  ): IMappedValue<Pick<IMonitorExtractionConfig, 'path' | 'name'>> {
    if (from === ExtractionSource.json) {
      const mapped = this.pathMapper.mapJsonPath(variable.property, site);
      return { value: mapped.value === null ? {} : { path: mapped.value }, items: mapped.items };
    }
    if (from === ExtractionSource.header) {
      const mapped = this.pathMapper.mapHeaderName(variable.property, site);
      return { value: mapped.value === null ? {} : { name: mapped.value }, items: mapped.items };
    }
    return { value: {}, items: [] };
  }
}
