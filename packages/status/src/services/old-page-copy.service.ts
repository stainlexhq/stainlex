import { statusIdPattern } from '../constants/status-id-pattern.constant.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import type { IOldPageCopy } from '../interfaces/i-old-page-copy.js';
import type { IOldPageCopyRequest } from '../interfaces/i-old-page-copy-request.js';
import type { IPageFileSource } from '../interfaces/i-page-file-source.js';
import type { IPlannedFile } from '../interfaces/i-planned-file.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IReadPageFiles } from '../interfaces/i-read-page-files.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISitePageRow } from '../interfaces/i-site-page-row.js';
import type { IStoreListing } from '../interfaces/i-store-listing.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { listImageKeys } from './list-image-keys.function.js';
import {
  isEmergencyId,
  isOldFileKey,
  readRecordId,
  toEmergencyKey,
} from './publish-key.function.js';
import { parseManifest } from './publish-manifest.service.js';
import { PublishWriteService } from './publish-write.service.js';
import { readLinkedPages } from './read-linked-pages.function.js';
import { readPageFiles } from './read-page-files.function.js';
import { readPageFields } from './read-page-fields.function.js';
import { assetFolder } from './to-asset-key.function.js';

/** The part of a page that names an incident's own page. */
const incidentLinkPattern = new RegExp(`incidents/(${statusIdPattern})`, 'g');

/** The part of a page that names a style, a script or an image. */
const assetLinkPattern = /assets\/[\da-f]{32}\.[a-z\d]+/g;

/** What the source says is published. */
interface IPublishedList {
  files: IPublishManifest['files'];
  /**
   * The hash of the live model when a command line published it, which may hold changes the database does not know; else
   * `null`. What an admin has published is in its database.
   */
  cliSite: string | null;
  isRead: boolean;
}

/** The ids of the changes made without the admin, as a published model lists them. */
type HeldFileIds = Pick<ISiteModel, 'emergencyIds'>;

/** The old pages that the database cannot draw. */
interface IUnknownPages extends IReadPageFiles {
  /** Those of them that the new store has already, from an earlier run of the same command. */
  presentKeys: ReadonlySet<string>;
}

/** Something the database has, or had. */
interface IKnownRow {
  id: string;
}

/**
 * Copies to another store what the database cannot draw (F50, design appendix §B, `publish --to`): the team's images, and
 * the old pages of which the database knows nothing, such as those of incidents that a restored backup does not have. The changes
 * made without the admin that the public page holds are copied too, for the pass to take in.
 *
 * @remarks
 * Every other old page is drawn from the database, which has the newest text. **The page of an incident that the database
 * knows is never copied, nor a month that links to one.** If the pass does not draw such a page, the incident was deleted or
 * taken back, and a copy would make it public again.
 */
export class OldPageCopyService {
  /**
   * Copies the files.
   *
   * @param request - from where and to where.
   * @returns what is in the new store now, and what could not be read.
   * @throws {PublishFailedException} when the new store fails.
   * @throws {ModelTooNewException} when a newer stainlex published the page.
   */
  async copyMissing(request: IOldPageCopyRequest): Promise<IOldPageCopy> {
    const { source, target } = request;
    const writes = new PublishWriteService(target);
    const { files: stored } = await writes.listStore();
    const isNew = (key: string): boolean => !stored.has(key);
    const imageKeys = (await this.readImageKeys(request)).filter(isNew);
    const images = await readPageFiles(source, imageKeys, isNamedByHash);

    const list = await this.readPublishedList(source);
    const pages = await this.readUnknownPages(request, list, stored);
    const newPages = pages.files.filter(({ key }) => !pages.presentKeys.has(key));
    const assetKeys = new Set(newPages.flatMap((page) => listMatches(page, assetLinkPattern)));
    const assets = await readPageFiles(source, [...assetKeys].filter(isNew), isNamedByHash);

    const changes = await this.readHeldChanges(request, list, stored);
    const newFiles = [...images.files, ...assets.files, ...changes.files, ...newPages];
    const entityTags = await writes.writeFiles(newFiles, null);
    return {
      carriedFiles: Object.fromEntries(
        [...assets.files, ...pages.files].map(({ key, sha256 }) => {
          const entityTag = entityTags.get(key) ?? stored.get(key)?.entityTag ?? '';
          return [key, { sha256, entityTag }] as const;
        }),
      ),
      copiedCount: newFiles.length,
      unreadKeys: [images, pages, assets, changes].flatMap(({ unreadKeys }) => unreadKeys),
      isListRead: list.isRead,
    };
  }

  /**
   * Reads the changes made without the admin that the public page holds and the database does not know. The pass that follows
   * takes them in; without them the new page would go back to before they were made.
   */
  private async readHeldChanges(
    { isTakingIn, reader, source }: IOldPageCopyRequest,
    { cliSite: site }: IPublishedList,
    stored: IStoreListing['files'],
  ): Promise<IReadPageFiles> {
    if (!isTakingIn || site === null) return { files: [], unreadKeys: [] };
    const modelKey = `site/${site}.json`;
    const model = await readPageFiles(source, [modelKey], ({ sha256 }) => sha256 === site);
    const [file] = model.files;
    if (file === undefined) return model;
    const { emergencyIds } = parseDocument<HeldFileIds>(file);
    const known = await reader.readAll<IKnownRow>({
      sql: 'SELECT id FROM emergencyEntry WHERE id IN (SELECT value FROM json_each(?1))',
      values: [JSON.stringify(emergencyIds)],
    });
    const knownIds = new Set(known.map(({ id }) => id));
    const keys = emergencyIds
      .filter((id) => isEmergencyId(id) && !knownIds.has(id))
      .map(toEmergencyKey);
    return readPageFiles(
      source,
      keys.filter((key) => !stored.has(key)),
      isJsonFile,
    );
  }

  /** Reads which images the team has set. */
  private async readImageKeys({
    pageId,
    reader,
  }: Pick<IOldPageCopyRequest, 'pageId' | 'reader'>): Promise<string[]> {
    const rows = await reader.readAll<ISitePageRow>({
      sql: 'SELECT id, revision, name, timeZone, settingsJson FROM page WHERE id = ?1',
      values: [pageId],
    });
    const linkedPages = await readLinkedPages(reader, pageId);
    return rows.flatMap((row) => listImageKeys({ page: readPageFields(row), linkedPages }));
  }

  /** Reads the `publish.json` of the source. A store in which there is none has no old page either. */
  private async readPublishedList(source: IPageFileSource): Promise<IPublishedList> {
    let bytes: Uint8Array | null;
    try {
      bytes = await source.readBytes('publish.json');
    } catch {
      return { files: {}, cliSite: null, isRead: false };
    }
    if (bytes === null) return { files: {}, cliSite: null, isRead: true };
    const manifest = parseManifest(new TextDecoder().decode(bytes));
    const cliSite = manifest?.writer === 'cli' ? manifest.site : null;
    return { files: manifest?.files ?? {}, cliSite, isRead: manifest !== null };
  }

  /** Reads the old pages that say nothing of any incident the database knows: from the new store what it has already. */
  private async readUnknownPages(
    { reader, source, target }: IOldPageCopyRequest,
    { files }: IPublishedList,
    stored: IStoreListing['files'],
  ): Promise<IUnknownPages> {
    const knownIds = await this.readKnownIncidentIds(reader);
    const pageKeys = Object.keys(files).filter(
      (key) => isOldFileKey(key) && !knownIds.has(readRecordId(key) ?? ''),
    );
    const isPublished = ({ key, sha256 }: IPlannedFile): boolean => files[key]?.sha256 === sha256;
    const present = await readPageFiles(
      target,
      pageKeys.filter((key) => stored.has(key)),
      isPublished,
    );
    // Another version in the new store is newer: a pass drew it there.
    const absentKeys = pageKeys.filter((key) => !stored.has(key));
    const absent = await readPageFiles(source, absentKeys, isPublished);
    const isUnknown = (page: IPlannedFile): boolean =>
      !listMatches(page, incidentLinkPattern).some((id) => knownIds.has(id));
    return {
      files: [...present.files, ...absent.files].filter(isUnknown),
      presentKeys: new Set(present.files.map(({ key }) => key)),
      unreadKeys: absent.unreadKeys,
    };
  }

  /** Reads which incidents the database has, or had: a change to one stays in the log after it was deleted. */
  private async readKnownIncidentIds(reader: IStatusReader): Promise<ReadonlySet<string>> {
    const rows = await reader.readAll<IKnownRow>({
      sql: `SELECT id FROM incident
  UNION SELECT targetId FROM change WHERE targetKind = ?1 AND targetId IS NOT NULL`,
      values: [ChangeTargetKind.incident],
    });
    return new Set(rows.map(({ id }) => id));
  }
}

/** @returns what a file of the page says, whose hash was checked. */
function parseDocument<TDocument>({ body }: IPlannedFile): TDocument {
  return JSON.parse(new TextDecoder().decode(body)) as TDocument;
}

/** Tells whether a file is one of ours, and not an error page of a CDN. */
function isJsonFile(file: IPlannedFile): boolean {
  try {
    return parseDocument<unknown>(file) !== null;
  } catch {
    return false;
  }
}

/**
 * Tells whether an image or another asset has the bytes its name was made from.
 *
 * @param file - the file as it was read.
 * @returns whether it is the published one.
 */
export function isNamedByHash({ key, sha256 }: IPlannedFile): boolean {
  return key.startsWith(`${assetFolder}${sha256.slice(0, 32)}.`);
}

/** @returns what a pattern finds in a file: its first group, or the whole match when it has none. */
function listMatches({ body }: IPlannedFile, pattern: RegExp): string[] {
  return [...new TextDecoder().decode(body).matchAll(pattern)].map(([match, id]) => id ?? match);
}
