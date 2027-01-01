import type { IClock } from '@stainlex/writer-kit';

import { publishTimes } from '../constants/publish-times.constant.js';
import type { IListedFile } from '../interfaces/i-listed-file.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishStart } from '../interfaces/i-publish-start.js';
import type { IStoreListing } from '../interfaces/i-store-listing.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { callPublishStore } from './call-publish-store.function.js';
import { resolvePublishHeaders } from './publish-headers.function.js';
import { isHashedKey, readRecordId, toEmergencyKey } from './publish-key.function.js';
import type { StoreSweepService } from './store-sweep.service.js';

/** What `publish.json` says is published. */
type PublishedKeys = Pick<IPublishManifest, 'files' | 'images'>;

/** What is published after a commit. */
interface INextKeys extends PublishedKeys {
  /** Who publishes it. */
  writer: IPublishManifest['writer'];
}

/** The time in `dropped` of a file that does not stay for its day. */
const goesAtOnce = 0;

/** Deletes what is not published any more (F50, design part 1 §5.1, step 6). */
export class PublishDeleteService {
  /**
   * @param target - the public store.
   * @param clock - the only source of now.
   * @param sweep - finds what stopped passes left behind.
   */
  constructor(
    private readonly target: IPublishTarget,
    private readonly clock: IClock,
    private readonly sweep: StoreSweepService,
  ) {}

  /**
   * Notes for `publish.json` which files a commit drops, so that a delete that is stopped is finished by the next pass. The
   * files of a deleted incident need no note, and nothing public should name it any more.
   *
   * @param replaced - what is published until the commit; `null` when nothing is.
   * @param next - what is published after it.
   * @param listing - what the store holds. What is gone from it needs no note any more.
   * @returns the times the dropped files left, by their keys, in the order of the keys; {@link goesAtOnce} for every older model
   *   when the admin publishes: a text may have been corrected, or an incident deleted, for something private in it. A command
   *   line only adds to the page, so the model it replaces says nothing that readers must not see, and waits for the admin.
   */
  noteDropped(
    replaced: IPublishManifest | null,
    next: INextKeys,
    listing: IStoreListing,
  ): IPublishManifest['dropped'] {
    if (replaced === null) return {};
    const nowMs = this.clock.now().getTime();
    const isPublished = createPublishedCheck(next);
    const readDropTime = (key: string): number =>
      next.writer === 'admin' && isModel(key) ? goesAtOnce : (replaced.dropped[key] ?? nowMs);
    const droppedKeys = new Set([
      ...Object.keys(replaced.dropped),
      ...Object.keys(replaced.files),
      ...replaced.images,
    ]);
    return Object.fromEntries(
      [...droppedKeys]
        .filter((key) => !isPublished(key) && listing.files.has(key) && readRecordId(key) === null)
        .sort()
        .map((key) => [key, readDropTime(key)]),
    );
  }

  /**
   * Deletes everything whose time has come.
   *
   * @param manifest - what is published now.
   * @param start - what the pass found when it began.
   * @throws {PublishFailedException} when the store fails. The next pass deletes the rest.
   */
  async deleteUnpublished(
    manifest: IPublishManifest,
    { isOtherAtWork, listing }: Pick<IPublishStart, 'isOtherAtWork' | 'listing'>,
  ): Promise<void> {
    const isPublished = createPublishedCheck(manifest);
    for (const file of listing.files.values()) {
      const { key } = file;
      if (isPublished(key)) continue;
      // Another writer may just have written a file again that was dropped long ago.
      const isDue =
        this.isDeletedAtOnce(key, manifest) ||
        (!isOtherAtWork && this.isOutOfUse(file, manifest, listing));
      if (isDue) await callPublishStore(`delete "${key}"`, () => this.target.delete(key));
    }
  }

  /**
   * Deletes the older models that an earlier pass meant to delete at once and did not get to: the admin may be gone for long.
   *
   * @param manifest - what is published now.
   * @param listing - what the store held.
   * @throws {PublishFailedException} when the store fails. The next pass deletes the rest.
   */
  async deleteWithdrawn(
    { dropped }: Pick<IPublishManifest, 'dropped'>,
    { files }: Pick<IStoreListing, 'files'>,
  ): Promise<void> {
    const isWithdrawn = (key: string): boolean => isModel(key) && dropped[key] === goesAtOnce;
    for (const key of [...files.keys()].filter(isWithdrawn)) {
      await callPublishStore(`delete "${key}"`, () => this.target.delete(key));
    }
  }

  /**
   * Deletes the files of `emergency/` whose changes the published page holds, as the very last thing a pass does.
   *
   * @remarks
   * A command line that began before the commit and misses its own file must find that somebody has published. While the pass
   * still has its file in `passes/`, it would take the older page for the live one, and tell the open pages so.
   *
   * @param fileIds - their ids.
   * @param listing - what the store held.
   * @throws {PublishFailedException} when the store fails. The next pass deletes the rest.
   */
  async deleteHeldFiles(
    fileIds: readonly string[],
    { files }: Pick<IStoreListing, 'files'>,
  ): Promise<void> {
    for (const key of fileIds.map(toEmergencyKey).filter((heldKey) => files.has(heldKey))) {
      await callPublishStore(`delete "${key}"`, () => this.target.delete(key));
    }
  }

  /**
   * Tells whether a file must go now. An incident's page does, whoever wrote it: the store was listed before the database was
   * read, so an incident with a page in the listing and none in the plan was deleted.
   */
  private isDeletedAtOnce(key: string, { dropped }: IPublishManifest): boolean {
    return (
      readRecordId(key) !== null ||
      dropped[key] === goesAtOnce ||
      (key in dropped && !isHashedKey(key))
    );
  }

  /** Tells whether nobody can need a file any more: not a copy of the page, and not an old page that is never drawn again. */
  private isOutOfUse(
    file: IListedFile,
    { dropped, files }: IPublishManifest,
    listing: IStoreListing,
  ): boolean {
    const droppedAtMs = dropped[file.key];
    if (droppedAtMs === undefined) return this.sweep.isLeftBehind(file);
    if (this.clock.now().getTime() - droppedAtMs <= publishTimes.droppedFileMs) return false;
    // No page loads a model. A page written before the file was dropped may load it still.
    return (
      isModel(file.key) ||
      !Object.keys(files).some(
        (key) => isPage(key) && (listing.files.get(key)?.modifiedAt.getTime() ?? 0) < droppedAtMs,
      )
    );
  }
}

/** @returns a check of whether a key is published. */
function createPublishedCheck({ files, images }: PublishedKeys): (key: string) => boolean {
  const imageKeys = new Set(images);
  return (key) => key in files || imageKeys.has(key);
}

/** @returns whether a file is a `site/<hash>.json`, which holds every incident of its time. */
function isModel(key: string): boolean {
  return key.startsWith('site/');
}

/** @returns whether a file is HTML, which loads others. */
function isPage(key: string): boolean {
  return resolvePublishHeaders(key).contentType.startsWith('text/html');
}
