import { type IImportedIncident, IncidentState, type IStatusReader } from '@stainlex/status';

import { importRules } from '../constants/import-rules.constant.js';
import { openIncidentStatesSql } from '../constants/statuspage-open-states.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import type {
  IImportEventParts,
  IImportProblem,
  IImportTarget,
} from '../interfaces/i-import-writing.js';
import type { IStagedIncident } from '../interfaces/i-staged-documents.js';
import { toImportRequest } from './import-request.function.js';
import { rebuildImportedSpans } from './import-spans.function.js';
import {
  hasUpdates,
  isMaintenance,
  toImportedParts,
  toImportedState,
  toImportedUpdates,
} from './imported-event-parts.function.js';
import { pause } from './pause.function.js';
import { withStatuses } from './imported-statuses.function.js';
import { toKeptProblems } from './kept-problems.function.js';

/** A component whose status an incident has set. */
interface IExplainedRow {
  componentId: string;
}

/**
 * Brings the incidents over with their updates and postmortems, each under its old id, so that its address stays (F50, design
 * part 3 §13).
 *
 * @remarks
 * Nobody is told of any. What is open stays open and holds its components; what is closed stays closed.
 */
export class ImportIncidentService {
  /**
   * @param reader - looks for what the open incidents say.
   * @param parts - what it works with.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly parts: IImportEventParts,
  ) {}

  /**
   * Writes the incidents, after the components.
   *
   * @param target - the import, and the page here.
   * @returns the incidents that stay because somebody changed them here.
   */
  async write({
    beforeBatch,
    importId,
    pageId,
  }: IImportTarget): Promise<readonly IImportProblem[]> {
    const { eventImports, random, staging } = this.parts;
    const problems: IImportProblem[] = [];
    const explainedIds = await this.readExplainedIds(importId);
    // That goes through all incidents, so whatever else waits gets its turn before the first batch.
    await pause(0, new AbortController().signal);
    const { incident: kind } = ImportItemKind;
    for await (const batch of staging.readBatches(
      importId,
      kind,
      importRules.eventBatchSize,
      beforeBatch,
    )) {
      const incidents = batch
        .filter(({ document }) => !isMaintenance(document) && hasUpdates(document))
        .map(({ document }) => this.toIncident(document, explainedIds));
      if (incidents.length === 0) continue;
      const kept = await eventImports.writeIncidents(toImportRequest(random, pageId), incidents);
      problems.push(...toKeptProblems(kept, incidents));
    }
    await rebuildImportedSpans(this.parts, pageId, beforeBatch);
    return problems;
  }

  /** @returns an incident as our page has it. */
  private toIncident(
    incident: IStagedIncident,
    explainedIds: ReadonlySet<string>,
  ): IImportedIncident {
    const { postmortem_body: text, postmortem_published_at: publishedAt } = incident;
    const { texts } = this.parts;
    const state = toImportedState(incident.status, IncidentState.investigating);
    const updates = withStatuses(incident, toImportedUpdates(incident, state, texts), explainedIds);
    const parts = toImportedParts(incident);
    return {
      ...{ ...parts, updates, isPostmortemUnproven: incident.is_postmortem_unproven ?? false },
      // `started_at` is when it was typed in. The trouble cannot have begun after the first word about it.
      startedAt: Math.min(parts.createdAt, updates[0]?.displayAt ?? Infinity),
      // Without a time it is a draft that nobody has published.
      postmortem:
        text === null || publishedAt === null
          ? null
          : { text: texts.convert(text), publishedAtMs: Date.parse(publishedAt) },
    };
  }

  /** @returns the components whose present status is the last word of an open incident. Statuspage gives the newest update first. */
  private async readExplainedIds(importId: string): Promise<ReadonlySet<string>> {
    const rows = await this.reader.readAll<IExplainedRow>({
      sql: `SELECT DISTINCT named.value ->> 'id' AS componentId
  FROM importItem, json_each(documentJson, '$.components') AS named
  WHERE importId = ?1 AND kind = ?2 AND documentJson ->> 'scheduled_for' IS NULL
    AND documentJson ->> 'status' IN (${openIncidentStatesSql})
    AND named.value ->> 'status' = (SELECT said.value ->> 'new_status'
      FROM json_each(documentJson, '$.incident_updates') AS written,
        json_each(written.value, '$.affected_components') AS said
      WHERE said.value ->> 'code' = named.value ->> 'id' ORDER BY written.key LIMIT 1)`,
      values: [importId, ImportItemKind.incident],
    });
    return new Set(rows.map(({ componentId }) => componentId));
  }
}
