import type { IClock } from '@stainlex/writer-kit';

import type { IPublishPassServices } from '../interfaces/i-publish-pass-services.js';
import type { IPublishStart } from '../interfaces/i-publish-start.js';
import { resolveStoreStanding } from './store-standing.function.js';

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
    const context = { ownSerials, notedSerial: note.serial, nowMs };
    return {
      state,
      listing,
      content,
      note,
      ...resolveStoreStanding(state.manifest, listing, context),
      isLastPassEnded: note.passStartedAt === null,
    };
  }
}
