import type { IClock } from '@stainlex/writer-kit';

import { OtherPagePublishedException } from '../exceptions/other-page-published.exception.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IPublishedPage, IRestoredRow } from '../interfaces/i-restored-page.js';
import type { IRestoreCatchUpParts } from '../interfaces/i-restore-catch-up-parts.js';
import type { IRestoreFindings } from '../interfaces/i-restore-findings.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { callPublishStore } from './call-publish-store.function.js';
import type { PublishManifestService } from './publish-manifest.service.js';
import { readSiteModel, toSiteModelKey } from './read-site-model.function.js';
import { readMarkedRevision } from './read-marked-revision.function.js';
import type { RestoreFindingService } from './restore-finding.service.js';
import type { TakeBackService } from './take-back.service.js';

/** @returns the text of a file as JSON: one that is damaged, and that a person has decided about, as a string. */
function toDocumentJson(text: string): string {
  try {
    JSON.parse(text);
    return text;
  } catch {
    return JSON.stringify(text);
  }
}

/** The services whose steps the catch-up puts in order. */
interface ICatchUpServices {
  manifests: Pick<PublishManifestService, 'readState'>;
  takeBacks: TakeBackService;
  findings: RestoreFindingService;
}

/**
 * Catches a restored database up with the public page, so that the page never goes back in time (F50, design part 3 §16.2).
 *
 * @remarks
 * - **Once, before the first pass:** everything public that the backup does not know comes back from the model that
 *   `publish.json` names. `takenInAt` is empty until that is done. Afterwards the database leads again: taking back twice
 *   would undo what the team has done since.
 * - **Then the first pass takes in `emergency/`,** as every pass does, and only that opens the gate of the clock.
 * - **What the page no longer shows** may have been deleted since the backup, and nobody but a person knows. While there is any
 *   of it, nothing is published until an owner has looked.
 *
 * Only the mark of `status restore` starts this. No comparison of numbers does. What the database may keep is decided by the
 * change that `publish.json` names. **When the log has it,** the database is that of the page, and as new: what was changed after
 * it is news. **When it has not,** the page went on without this database, and is right about all it shows. What somebody changed
 * here meanwhile, in an old copy, is shown to an owner.
 */
export class RestoreCatchUpService {
  /**
   * @param parts - the database and the public store.
   * @param services - read what is public, write what the database lacks, and compare the two.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly parts: IRestoreCatchUpParts,
    private readonly services: ICatchUpServices,
    private readonly clock: IClock,
  ) {}

  /**
   * Does what comes before a pass of a restored page. For any other page it costs one read of the database.
   *
   * @param pageId - the page.
   * @returns whether the page may be published now.
   * @throws {PublishFailedException} when the public store cannot be read.
   * @throws {OtherPagePublishedException} when the store holds another page.
   */
  async prepare(pageId: string): Promise<boolean> {
    const restored = await this.readRestored(pageId);
    if (restored === null) return true;
    const published = await this.readPublished(pageId, restored);
    if (restored.takenInAt === null) {
      await this.takeBack(pageId, published);
      return this.prepare(pageId);
    }
    // The page has gone on since: this is an old copy of a restored database, which the pass refuses.
    if (isOvertaken(published, restored)) return true;
    const found = await this.services.findings.find(pageId, published, restored);
    const { components, groups, incidents, linkedPages } = found;
    const missing = [...incidents, ...groups, ...components, ...linkedPages];
    return missing.length === 0 && found.unknownPageCount === 0;
  }

  /**
   * Lists what an owner has to decide.
   *
   * @param pageId - the page.
   * @returns what the public page no longer shows; `null` for a page that no owner has to look at.
   * @throws {PublishFailedException} when the public store cannot be read.
   */
  async readFindings(pageId: string): Promise<IRestoreFindings | null> {
    const restored = await this.readRestored(pageId);
    if (restored === null) return null;
    const published = await this.readPublished(pageId, restored);
    return this.services.findings.find(pageId, published, restored);
  }

  private async readRestored(pageId: string): Promise<IRestoredRow | null> {
    const [row] = await this.parts.store.reader.readAll<IRestoredRow>({
      sql: `SELECT page.name, restoredAt, takenInAt, takenBackChangeMark, ownAfterRevision FROM publication JOIN page ON page.id = pageId
  WHERE pageId = ?1 AND restoredAt IS NOT NULL`,
      values: [pageId],
    });
    return row ?? null;
  }

  /** Reads what is public; `null` for a store that nothing was published to. */
  private async readPublished(
    pageId: string,
    { name }: IRestoredRow,
  ): Promise<IPublishedPage | null> {
    const { entityTag, manifest } = await this.services.manifests.readState();
    if (entityTag === null) return null;
    if (manifest === null) {
      throw new PublishFailedException(
        'read "publish.json"',
        'the file is damaged, so nobody can tell what the restored database lacks. Put an earlier version of the file back, or delete it to publish the page as it was in the backup.',
      );
    }
    const model = await readSiteModel(this.parts.target, manifest, this.parts.isSiteModel);
    if (model === null) {
      const action = `read "${toSiteModelKey(manifest)}"`;
      throw new PublishFailedException(action, 'there is no such file.');
    }
    if (model.page.id !== pageId) throw new OtherPagePublishedException(name, model.page.name);
    const { reader } = this.parts.store;
    const editionRevision = await readMarkedRevision(reader, pageId, manifest.adminChangeMark);
    return { manifest, model, editionRevision };
  }

  /** Takes back all that is public and unknown here, and then notes that it is done. */
  private async takeBack(pageId: string, published: IPublishedPage | null): Promise<void> {
    if (published !== null) {
      const { editionRevision, model } = published;
      const { takeBacks } = this.services;
      const isPageRight = editionRevision === null;
      if (isPageRight) {
        await takeBacks.takeBackSettings(pageId, model);
        await takeBacks.takeBackLinkedPages(pageId, model);
      }
      await takeBacks.takeBackComponents(pageId, model, isPageRight);
      await takeBacks.takeBackEvents(pageId, model, isPageRight);
      // Last: what no incident explains was set by hand.
      await takeBacks.takeBackRecords(pageId, published);
      await this.noteEmergencyFiles(model);
    }
    await this.parts.store.outsideWrites.write([
      {
        // No time yet: nobody has read what is in `emergency/` and not on the page. The next pass does, and notes when.
        sql: `UPDATE publication SET takenInAt = 0, takenBackChangeMark = ?2,
  ownAfterRevision = CASE WHEN ?3 = 1 THEN publishedRevision END WHERE pageId = ?1`,
        values: [
          ...[pageId, published?.manifest.adminChangeMark ?? null],
          Number(published?.editionRevision === null),
        ],
      },
    ]);
  }

  /** Notes the changes made without the admin that are on the page already, so that nobody takes them in again. */
  private async noteEmergencyFiles({ emergencyIds }: ISiteModel): Promise<void> {
    const seenAt = this.clock.now().getTime();
    for (const id of emergencyIds) {
      const key = `emergency/${id}.json`;
      const file = await callPublishStore(`read "${key}"`, () => this.parts.target.read(key));
      await this.parts.store.outsideWrites.write([
        {
          // One that waited when the backup was made was taken in or decided about since.
          sql: `INSERT INTO emergencyEntry (id, state, documentJson, seenAt) VALUES (?1, 'takenIn', ?2, ?3)
  ON CONFLICT (id) DO UPDATE SET state = excluded.state, reason = NULL
  WHERE state = 'conflict' AND NOT EXISTS (SELECT 1 FROM change WHERE change.id = excluded.id)`,
          values: [id, toDocumentJson(file?.text ?? '{}'), seenAt],
        },
      ]);
    }
  }
}

/** Tells whether the page was published by another database after this one took back what was public. */
function isOvertaken(
  published: IPublishedPage | null,
  { takenBackChangeMark }: IRestoredRow,
): boolean {
  return (
    published?.editionRevision === null &&
    published.manifest.adminChangeMark !== takenBackChangeMark
  );
}
