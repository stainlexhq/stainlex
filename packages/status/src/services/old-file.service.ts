import { withdrawPostmortemAction } from '../constants/withdraw-postmortem-action.constant.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { IOldFiles } from '../interfaces/i-old-files.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishStart } from '../interfaces/i-publish-start.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISiteWindow } from '../interfaces/i-site-window.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { isEnded, readListedMoment } from './page-events.service.js';
import { isOldFileKey, readRecordId } from './publish-key.function.js';
import { planDocuments } from './publish-plan.service.js';
import type { SiteModelMapperService } from './site-model-mapper.service.js';
import type { SiteRowsService } from './site-rows.service.js';

/** The length of the longest month, with the hour a change of the clocks can add. */
const longestMonthMs = (31 * 24 + 1) * 3_600_000;

/** An incident that was changed. */
interface IChangedIncidentRow {
  id: string;
  /** Whether its postmortem was taken back. */
  isTextWithdrawn: 0 | 1;
}

/** What was done to incidents since the published edition. */
interface IChangedIncidents extends Pick<IOldFiles, 'isTextWithdrawn'> {
  /** Those that were changed or deleted. */
  changedIds: ReadonlySet<string>;
}

/**
 * Looks after the pages and files of incidents and months that have left the public model (F50, design part 1 §5.1, "Old
 * pages"). An address readers were given never dies.
 *
 * @remarks
 * The model holds 90 days and the 50 newest events. What falls out of it stays in the store as it is, and costs a pass
 * nothing. Only when an incident changed, or when the store lost files, is the whole history read from the database and drawn
 * from.
 */
export class OldFileService {
  /**
   * @param reader - reads the change log.
   * @param rows - reads the history.
   * @param mapper - makes public events of it.
   * @param documentSource - draws the files.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly rows: SiteRowsService,
    private readonly mapper: SiteModelMapperService,
    private readonly documentSource: ISiteDocumentSource,
  ) {}

  /**
   * Decides which old files are drawn again and which stay as they are.
   *
   * @param start - what the pass found when it began.
   * @param model - the public model. Its serial number and time of change are in no old file.
   * @returns the old files. Those of a deleted incident are not among them.
   */
  async resolveOldFiles(start: IPublishStart, model: ISiteModel): Promise<IOldFiles> {
    const manifest = start.state.manifest;
    const publishedFiles = selectOldFiles(manifest?.files ?? {});
    const { changedIds, isTextWithdrawn } = await this.readChangedIncidents(
      start.content,
      readTrustedRevision(start),
    );
    const lostKeys = new Set(start.changedKeys.filter(isOldFileKey));
    const isAsItWas =
      manifest !== null &&
      changedIds.size === 0 &&
      lostKeys.size === 0 &&
      !hasOldOpenEvent(model, start.content.days);
    if (isAsItWas) {
      return { files: [], keptFiles: publishedFiles, isChanged: false, isTextWithdrawn };
    }

    const events = this.mapper.mapEvents(await this.rows.readHistory(start.content.rows));
    const documents = await this.documentSource.createOldDocuments({
      model,
      history: { ...model, events },
      publishedKeys: Object.keys(publishedFiles),
      isWanted: (key) => {
        const recordId = readRecordId(key);
        // Which months an incident was in before it changed, nobody knows any more: so all of them are drawn and compared.
        const isTouched = recordId === null || changedIds.has(recordId);
        return isTouched || !(key in publishedFiles) || lostKeys.has(key);
      },
    });
    const eventIds = new Set(events.map(({ id }) => id));
    const isKept = (key: string): boolean => {
      const recordId = readRecordId(key);
      return recordId === null || eventIds.has(recordId);
    };
    const files = await planDocuments(documents);
    const isChanged =
      files.some(({ key, sha256 }) => publishedFiles[key]?.sha256 !== sha256) ||
      !Object.keys(publishedFiles).every(isKept);
    return {
      files,
      keptFiles: selectFiles(publishedFiles, isKept),
      ...{ isChanged, isTextWithdrawn },
    };
  }

  /** Reads which incidents changed, or were deleted, since the revision that is public. */
  private async readChangedIncidents(
    { rows: { page } }: IPublishStart['content'],
    publishedRevision: number,
  ): Promise<IChangedIncidents> {
    const { id: pageId, revision } = page;
    if (revision === publishedRevision) return { changedIds: new Set(), isTextWithdrawn: false };
    const rows = await this.reader.readAll<IChangedIncidentRow>({
      sql: `SELECT targetId AS id, MAX(action = ?4) AS isTextWithdrawn FROM change
  WHERE pageId = ?1 AND targetKind = ?2 AND json_extract(detailJson, '$.revision') > ?3 GROUP BY targetId`,
      values: [pageId, ChangeTargetKind.incident, publishedRevision, withdrawPostmortemAction],
    });
    return {
      changedIds: new Set(rows.map(({ id }) => id)),
      isTextWithdrawn: rows.some((row) => row.isTextWithdrawn === 1),
    };
  }
}

/**
 * Decides up to which revision the old files of the store are right. The note says what this database last published, which may
 * have been to another store: `publishTo` can change, and `publish --to` notes nothing. Then only the change that `publish.json`
 * names knows. It counts by its revision in this database. After a restore it is not here: then the old files are those of the page,
 * which may be newer, and only what was changed here since this database last published is drawn again.
 */
function readTrustedRevision({
  editionRevision,
  note,
  state: { manifest },
}: IPublishStart): number {
  const isLastPassHere = manifest === null || manifest.serial === note.serial;
  return isLastPassHere || editionRevision === null
    ? note.publishedRevision
    : Math.min(note.publishedRevision, editionRevision);
}

/**
 * @param files - the published files.
 * @returns those that may outlive the model.
 */
export function selectOldFiles(files: IPublishManifest['files']): IPublishManifest['files'] {
  return selectFiles(files, isOldFileKey);
}

/** @returns the files whose key passes. */
function selectFiles(
  files: IPublishManifest['files'],
  isSelected: (key: string) => boolean,
): IPublishManifest['files'] {
  return Object.fromEntries(Object.entries(files).filter(([key]) => isSelected(key)));
}

/**
 * Tells whether an event is still open that may have begun in an old month. The page of its month was last drawn as one that
 * asks for newer versions, which a file that stays as it is must not do. The month in which the 90 days begin can be old
 * already.
 */
function hasOldOpenEvent({ events }: ISiteModel, { startMs }: ISiteWindow): boolean {
  return events.some(
    (event) => !isEnded(event) && readListedMoment(event) < startMs + longestMonthMs,
  );
}
