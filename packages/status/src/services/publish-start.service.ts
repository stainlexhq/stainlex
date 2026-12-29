import type { IClock } from '@stainlex/writer-kit';

import { publishTimes } from '../constants/publish-times.constant.js';
import type { IOpenPass } from '../interfaces/i-open-pass.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishPassServices } from '../interfaces/i-publish-pass-services.js';
import type { IPublishStart } from '../interfaces/i-publish-start.js';
import type { IStoreListing } from '../interfaces/i-store-listing.js';

/** Reads all a publishing pass decides from (F50, design part 1 §5.1, step 1). */
export class PublishStartService {
  /**
   * @param services - read the store, the page and the note of the last pass.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly services: Pick<
      IPublishPassServices,
      'contents' | 'manifests' | 'notes' | 'writes'
    >,
    private readonly clock: IClock,
  ) {}

  /**
   * Reads `publish.json`, then the store, then the page.
   *
   * @remarks
   * The order matters. A commit after the first read makes this pass's own fail, so what follows is never older than what is
   * published. And an incident's page can be in the listing only if the incident was in the database before.
   *
   * @param pageId - the page.
   * @param ownSerials - the serial numbers of this pass's earlier rounds.
   * @returns what there is.
   * @throws {PublishFailedException} when the store cannot be read.
   * @throws {ModelTooNewException} when a newer stainlex published the page.
   */
  async readStart(pageId: string, ownSerials: ReadonlySet<number>): Promise<IPublishStart> {
    const { contents, manifests, notes, writes } = this.services;
    const state = await manifests.readState();
    const listing = await writes.listStore();
    const nowMs = this.clock.now().getTime();
    const content = await contents.readContent(pageId, nowMs);
    const note = await notes.readNote(pageId);
    const publishedSerial = state.manifest?.serial ?? 0;
    // Of one database only one pass runs at a time, so nobody waits for the last one it noted. Its file stays all the same:
    // a pass can outlive its lease, and two servers on one database are a mistake that happens.
    const isAtWork = ({ serial, startedAtMs }: IOpenPass): boolean =>
      !ownSerials.has(serial) &&
      serial !== note.serial &&
      nowMs - startedAtMs <= publishTimes.passPatienceMs;
    const isOver = ({ serial, startedAtMs }: IOpenPass): boolean =>
      ownSerials.has(serial) || nowMs - startedAtMs > publishTimes.openPassMs;
    const openSerials = listing.openPasses.map(({ serial }) => serial);
    return {
      state,
      listing,
      content,
      note,
      lastSerial: Math.max(publishedSerial, note.serial, ...openSerials),
      changedKeys: listChangedKeys(state.manifest, listing),
      endedSerials: listing.openPasses.filter(isOver).map(({ serial }) => serial),
      isOtherAtWork: listing.openPasses.some(isAtWork),
      isLastPassEnded: note.passStartedAt === null,
    };
  }
}

/** @returns the published files that the store does not hold, or holds in another version. */
function listChangedKeys(manifest: IPublishManifest | null, { files }: IStoreListing): string[] {
  return Object.entries(manifest?.files ?? {})
    .filter(([key, { entityTag }]) => files.get(key)?.entityTag !== entityTag)
    .map(([key]) => key);
}
