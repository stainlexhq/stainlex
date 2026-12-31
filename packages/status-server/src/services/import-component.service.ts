import {
  ComponentStatus,
  type IImportedComponent,
  type ImportedGroup,
  type IStatusReader,
} from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import {
  hasUpdatesSql,
  openIncidentStatesSql,
  runningMaintenanceStatesSql,
} from '../constants/statuspage-open-states.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type { IImportComponentParts, IImportTarget } from '../interfaces/i-import-writing.js';
import type {
  IStatuspageComponent,
  IStatuspageComponentGroup,
} from '../interfaces/i-statuspage-component.js';
import { toImportRequest } from './import-request.function.js';

const { underMaintenance } = ComponentStatus;

/** A component that an incident names. */
interface INamedComponentRow {
  componentId: string;
}

/**
 * Brings the groups and the components over: ids, texts, order, dates and switches (F50, design part 3 §13).
 *
 * @remarks
 * Statuspage has one status for a component and does not say who set it. While an open incident or a running maintenance names the
 * component, the status is taken for theirs, and comes with them; else it was set by hand and is the component's own. Taken for
 * both, the component would stay down here after the incident is resolved. Only a maintenance puts a component under maintenance,
 * and it says nothing else.
 */
export class ImportComponentService {
  /**
   * @param reader - looks for the incidents that name a component.
   * @param parts - what it works with.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly parts: IImportComponentParts,
  ) {}

  /**
   * Writes them, the groups first.
   *
   * @param target - the import, and the page here.
   */
  async write({ importId, pageId }: IImportTarget): Promise<void> {
    const { componentImports, random, staging } = this.parts;
    const { batchSize } = importRules;
    const groups = staging.readBatches(importId, ImportItemKind.componentGroup, batchSize);
    for await (const batch of groups) {
      const rows = batch.map(({ document }) => toImportedPart(document));
      await componentImports.writeGroups(toImportRequest(random, pageId), rows);
    }
    const namedIds = await this.readNamedIds(importId);
    const components = staging.readBatches(importId, ImportItemKind.component, batchSize);
    for await (const batch of components) {
      // Statuspage lists each group among the components too.
      const rows = batch
        .filter(({ document }) => !document.group)
        .map(({ document }) => toImportedComponent(document, namedIds));
      if (rows.length === 0) continue;
      await componentImports.writeComponents(toImportRequest(random, pageId), rows);
    }
  }

  /** @returns the components whose status an open incident or a running maintenance has set. */
  private async readNamedIds(importId: string): Promise<ReadonlySet<string>> {
    const rows = await this.reader.readAll<INamedComponentRow>({
      sql: `SELECT DISTINCT named.value ->> 'id' AS componentId
  FROM importItem, json_each(documentJson, '$.components') AS named
  WHERE importId = ?1 AND kind = ?2 AND ${hasUpdatesSql}
    AND (named.value ->> 'status' <> '${underMaintenance}' AND documentJson ->> 'status' IN (${openIncidentStatesSql})
      OR named.value ->> 'status' = '${underMaintenance}' AND documentJson ->> 'status' IN (${runningMaintenanceStatesSql}))`,
      values: [importId, ImportItemKind.incident],
    });
    return new Set(rows.map(({ componentId }) => componentId));
  }
}

/** @returns what a group and a component both have. */
function toImportedPart(part: IStatuspageComponent | IStatuspageComponentGroup): ImportedGroup {
  const { created_at, description, id, name, position, updated_at } = part;
  return {
    ...{ id, name, description, position },
    ...{ createdAtMs: Date.parse(created_at), updatedAtMs: Date.parse(updated_at) },
  };
}

/** @returns a component as our page has it. Its automation address is a secret and stays where it is. */
function toImportedComponent(
  component: IStatuspageComponent,
  namedIds: ReadonlySet<string>,
): IImportedComponent {
  const part = toImportedPart(component);
  const status = Object.values(ComponentStatus).find((one) => String(one) === component.status);
  const isOwn = !namedIds.has(component.id);
  return {
    ...part,
    groupId: component.group_id,
    startDate: component.start_date,
    ownStatus: isOwn && status !== undefined ? status : ComponentStatus.operational,
    // A change of the status changes this time too, so the status is at least as old.
    ownStatusSinceMs: part.updatedAtMs,
    isUptimeShown: component.showcase,
    isShownOnlyWhenDegraded: component.only_show_if_degraded,
  };
}
