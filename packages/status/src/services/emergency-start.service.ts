import type { IDocumentValidator } from '@stainlex/monitor';
import type { IClock } from '@stainlex/writer-kit';

import { ModelTooNewException } from '../exceptions/model-too-new.exception.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type {
  IEmergencyRun,
  IEmergencyStart,
  ILiveState,
} from '../interfaces/i-emergency-start.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { callPublishStore } from './call-publish-store.function.js';
import type { EmergencyFileService } from './emergency-file.service.js';
import { isOldFileKey, readRecordId } from './publish-key.function.js';
import type { PublishManifestService } from './publish-manifest.service.js';
import type { PublishWriteService } from './publish-write.service.js';
import { parseSiteModelText } from './site-model-text.function.js';
import { resolveStoreStanding } from './store-standing.function.js';

/** Reads the published page and the changes it lacks, from the public store alone (F50, design part 1 §5.4, step 2). */
export class EmergencyStartService {
  /**
   * @param target - the public store.
   * @param reads - read `publish.json`, the listing and the files of `emergency/`.
   * @param clock - the only source of now.
   * @param isSiteModel - the compiled `siteModelSchema`.
   */
  constructor(
    private readonly target: IPublishTarget,
    private readonly reads: IEmergencyReads,
    private readonly clock: IClock,
    private readonly isSiteModel: IDocumentValidator<ISiteModel>,
  ) {}

  /**
   * Reads `publish.json`, then the store, then the model it names, then the files.
   *
   * @remarks
   * The order matters. The admin deletes a file only after it has published the page that holds its change. So a file that is
   * missing here is in the model, or somebody published after the first read, and then this round's commit is refused.
   *
   * @param run - what this command has read and taken before. The files read here are added.
   * @returns what there is; `null` when somebody published meanwhile and has deleted the model: begin again.
   * @throws {PublishFailedException} when the store cannot be read, or holds no page.
   * @throws {ModelTooNewException} when a newer stainlex published the page. It names its version.
   */
  async readStart({ knownFiles, ownSerials }: IEmergencyRun): Promise<IEmergencyStart | null> {
    const state = await this.requireLiveState();
    const listing = await this.reads.writes.listStore();
    const model = await this.readModel(state);
    if (model === null) return null;
    await this.reads.files.readFiles(listing.emergencyFileIds, knownFiles);
    const files = listing.emergencyFileIds.map((id) => knownFiles.get(id) ?? null);
    const nowMs = this.clock.now().getTime();
    const context = { ownSerials, notedSerial: 0, nowMs };
    const standing = resolveStoreStanding(state.manifest, listing, context);
    const eventIds = new Set(model.events.map(({ id }) => id));
    return {
      ...{ state, listing, model, isLastPassEnded: true, ...standing },
      files: files.filter((file) => file !== null),
      // An old page cannot be drawn from the model, so the admin puts it right.
      changedKeys: standing.changedKeys.filter(
        (key) => !isOldFileKey(key) || eventIds.has(readRecordId(key) ?? ''),
      ),
    };
  }

  /** Reads `publish.json`; throws when there is none that can be read. */
  private async requireLiveState(): Promise<ILiveState> {
    const { entityTag, manifest } = await this.reads.manifests.readState();
    if (manifest !== null && entityTag !== null) return { manifest, entityTag };
    throw new PublishFailedException(
      'read "publish.json"',
      entityTag === null
        ? 'there is no such file. Check the address of the store: a page must have been published there before.'
        : 'the file is damaged. The admin mends it with its next pass.',
    );
  }

  /** Reads the live model; `null` when somebody published since and deleted it. */
  private async readModel({ entityTag, manifest }: ILiveState): Promise<ISiteModel | null> {
    const key = `site/${manifest.site}.json`;
    const file = await callPublishStore(`read "${key}"`, () => this.target.read(key));
    if (file === null) {
      if ((await this.reads.manifests.readState()).entityTag !== entityTag) return null;
      throw new PublishFailedException(`read "${key}"`, 'there is no such file.');
    }
    try {
      return parseSiteModelText(file.text, this.isSiteModel);
    } catch (error) {
      if (!(error instanceof ModelTooNewException)) throw error;
      throw new ModelTooNewException(error.foundVersion, error.knownVersion, manifest.generator);
    }
  }
}

/** What reads the parts of a start. */
interface IEmergencyReads {
  manifests: Pick<PublishManifestService, 'readState'>;
  writes: Pick<PublishWriteService, 'listStore'>;
  files: Pick<EmergencyFileService, 'readFiles'>;
}
