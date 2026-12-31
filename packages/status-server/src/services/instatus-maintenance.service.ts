import { IncidentState } from '@stainlex/status';

import { instatusMaintenanceStates } from '../constants/instatus-words.constant.js';
import type { IImportRun } from '../interfaces/i-import-reading.js';
import type { IPublicAnswer } from '../interfaces/i-public-answer.js';
import type { InstatusPublicPageService } from './instatus-public-page.service.js';
import { InstatusRow } from './instatus-row.service.js';
import { parseJson } from './parse-json.function.js';
import type { PublicProofService } from './public-proof.service.js';
import { hasWords, readVisibleText } from './visible-html.function.js';

/** What of the page is active: among others the maintenances that go on and those that are to come (raw 21 §8). */
const summaryPath = '/v3/summary.json';

/** The status of the public page of a maintenance that was called off (raw 21 §5). */
const calledOffStatus = 500;

/** @returns whether an answer says something: a failure that lasts does so of a maintenance that was over before it could begin. */
function isDecisive({ isPassing, status }: IPublicAnswer, row: InstatusRow): boolean {
  if (!isPassing) return true;
  const resolvedAt = row.timeOrNull('resolved');
  return status === calledOffStatus && resolvedAt !== null && resolvedAt < row.time('start');
}

/**
 * Finds out which maintenances everybody can see (F50, task 1908).
 *
 * @remarks
 * They say nothing of it themselves, unlike incidents. **One comes over only when the public page shows it:** in its summary, which has all
 * that go on or are to come and takes one request, or else at its own address, which takes one for each. A private one leads to the front
 * page from there. 300 past ones take 300 requests, which are a quarter of an hour.
 */
export class InstatusMaintenanceService {
  /**
   * @param pages - asks the public page.
   * @param proofs - keeps what was found out.
   */
  constructor(
    private readonly pages: Pick<InstatusPublicPageService, 'readEach'>,
    private readonly proofs: PublicProofService,
  ) {}

  /**
   * Looks for some maintenances on the public page. What was found out before a stop is not asked for again.
   *
   * @param run - the reading, whose pace this keeps to.
   * @param maintenances - the rows of one answer.
   * @returns the ids of those that everybody can see.
   */
  async listPublic(
    run: IImportRun,
    maintenances: readonly InstatusRow[],
  ): Promise<ReadonlySet<string>> {
    const unmarked = maintenances.filter((row) => !row.has('visibilityState'));
    const isActive = (row: InstatusRow): boolean =>
      instatusMaintenanceStates.get(row.text('status')) !== IncidentState.completed;
    const publicIds = new Set(unmarked.some(isActive) ? await this.listActive(run) : []);
    for (const row of unmarked.filter((one) => !publicIds.has(one.id()))) {
      const isShown = await this.proofs.resolve(run.importId, row, () => this.isShown(run, row));
      if (isShown) publicIds.add(row.id());
    }
    return publicIds;
  }

  /** @returns the ids in the summary; none when it cannot be read, since each can still be asked for by itself. */
  private async listActive(run: IImportRun): Promise<string[]> {
    for await (const { text } of this.pages.readEach(run, summaryPath)) {
      const document = text === null ? undefined : parseJson(text);
      if (document === undefined) continue;
      return InstatusRow.readList([document], summaryPath)
        .flatMap((summary) =>
          summary.has('activeMaintenances') ? summary.rows('activeMaintenances') : [],
        )
        .map((row) => row.id());
    }
    return [];
  }

  /** @returns whether the page of a maintenance says its name; `null` when nobody could tell now. */
  private async isShown(run: IImportRun, row: InstatusRow): Promise<boolean | null> {
    const name = row.name().replaceAll(/\s+/g, ' ');
    if (name === '') return false;
    let isKnown = true;
    for await (const answer of this.pages.readEach(run, `/${row.id()}`)) {
      if (answer.text !== null && hasWords(readVisibleText(answer.text), name)) return true;
      isKnown &&= isDecisive(answer, row);
    }
    return isKnown ? false : null;
  }
}
