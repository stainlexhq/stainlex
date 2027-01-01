import {
  ComponentStatus,
  type IImportedComponent,
  type ImportedGroup,
  type IStatusReader,
} from '@stainlex/status';

import { componentTextLimits } from '../constants/component-text-limits.constant.js';
import { importProblemWords } from '../constants/import-problem-words.constant.js';
import { importRules } from '../constants/import-rules.constant.js';
import {
  hasUpdatesSql,
  openIncidentStatesSql,
  runningMaintenanceStatesSql,
} from '../constants/statuspage-open-states.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type {
  IImportComponentParts,
  IImportProblem,
  IImportTarget,
} from '../interfaces/i-import-writing.js';
import type {
  IStatuspageComponent,
  IStatuspageComponentGroup,
} from '../interfaces/i-statuspage-component.js';
import { toImportRequest } from './import-request.function.js';
import { toKeptProblems } from './kept-problems.function.js';
import { removeHiddenHtml } from './remove-hidden-html.function.js';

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
   * @returns the descriptions that are too long for the forms here and stay behind, and what stays because it was changed here.
   */
  async write(target: IImportTarget): Promise<IImportProblem[]> {
    const problems = await this.writeGroups(target);
    const { beforeBatch, importId, pageId } = target;
    const { componentImports, random, staging } = this.parts;
    const namedIds = await this.readNamedIds(importId);
    const kind = ImportItemKind.component;
    for await (const batch of staging.readBatches(
      importId,
      kind,
      importRules.batchSize,
      beforeBatch,
    )) {
      // Statuspage lists each group among the components too.
      const documents = batch
        .map(({ document }) => withVisibleDescription(document))
        .filter(({ group }) => !group);
      if (documents.length === 0) continue;
      problems.push(...findLongDescriptions(documents));
      const rows = documents.map((document) => toImportedComponent(document, namedIds));
      const kept = await componentImports.writeComponents(toImportRequest(random, pageId), rows);
      problems.push(...toKeptProblems(kept, rows));
    }
    return problems;
  }

  /** Writes the groups. @returns as {@link write}. */
  private async writeGroups({
    beforeBatch,
    importId,
    pageId,
  }: IImportTarget): Promise<IImportProblem[]> {
    const { componentImports, random, staging } = this.parts;
    const problems: IImportProblem[] = [];
    const kind = ImportItemKind.componentGroup;
    for await (const batch of staging.readBatches(
      importId,
      kind,
      importRules.batchSize,
      beforeBatch,
    )) {
      const documents = batch.map(({ document }) => withVisibleDescription(document));
      problems.push(...findLongDescriptions(documents));
      const rows = documents.map(toImportedPart);
      const kept = await componentImports.writeGroups(toImportRequest(random, pageId), rows);
      problems.push(...toKeptProblems(kept, rows));
    }
    return problems;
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

/** @returns a group or a component, with what readers see of its description. */
function withVisibleDescription<TPart extends Pick<IStatuspageComponent, 'description'>>(
  part: TPart,
): TPart {
  const { description } = part;
  return description === null ? part : { ...part, description: removeHiddenHtml(description) };
}

/** @returns whether the forms here would refuse a description at every save. */
function isTooLong(description: string | null): boolean {
  return (description?.length ?? 0) > componentTextLimits.description;
}

/** @returns what is said of the descriptions that stay behind. */
function findLongDescriptions(
  parts: ReadonlyArray<Pick<IStatuspageComponent, 'name' | 'description'>>,
): IImportProblem[] {
  const most = componentTextLimits.description;
  return parts
    .filter(({ description }) => isTooLong(description))
    .map(({ description, name }) => ({
      name,
      text: importProblemWords.descriptionTooLong(description?.length ?? 0, most),
    }));
}

/** @returns what a group and a component both have. */
function toImportedPart(part: IStatuspageComponent | IStatuspageComponentGroup): ImportedGroup {
  const { created_at, description, id, name, position, updated_at } = part;
  return {
    ...{ id, name, position },
    description: isTooLong(description) ? null : description,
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
