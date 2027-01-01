import {
  DryRunPublishTarget,
  type EmergencyPublishService,
  type IOldPageStore,
  type IPageMoveOutcome,
  type IPublishTarget,
  PageMoveService,
  PublicPageSourceService,
} from '@stainlex/status';

import type { IStatusEmergencyParts } from '../interfaces/i-status-emergency-parts.js';
import type { IStatusEmergencyPublishOutcome } from '../interfaces/i-status-emergency-publish-outcome.js';
import type {
  IStatusEmergencyPublishRequest,
  IStatusEmergencyRequest,
  IStatusPagePlaces,
} from '../interfaces/i-status-emergency-request.js';

/** Writes to the public store without the admin, with the store's key alone (F50, design part 1 §5.4). */
export class StatusEmergencyService {
  /** @param parts - the writer, and what opens the store. */
  constructor(private readonly parts: IStatusEmergencyParts) {}

  /**
   * Opens the store for one command. It makes no call yet.
   *
   * @param request - which store, and the command.
   * @returns the writer.
   * @throws {StatusStoreRefusedException} when the key cannot work.
   */
  open(request: IStatusEmergencyRequest): EmergencyPublishService {
    return this.createPublisher(request, this.openStore(request));
  }

  /**
   * Publishes the page with every change it lacks; or moves it to a new store.
   *
   * @param request - which store, and from where when the page moves.
   * @returns how it ended.
   * @throws {StatusStoreRefusedException} when the store cannot be used.
   * @throws {PublishFailedException} when the store failed, or there is no page to publish.
   * @throws {ModelTooNewException} when a newer stainlex published the page.
   */
  async publish(request: IStatusEmergencyPublishRequest): Promise<IStatusEmergencyPublishOutcome> {
    const { isDrill, isDryRun } = request;
    const { clock } = this.parts;
    const store = this.openStore(request);
    if (!isDryRun) {
      return { ...(await this.publishTo(request, store)), plannedChanges: null, drill: null };
    }
    const target = new DryRunPublishTarget(store, clock);
    const outcome = await this.publishTo(request, target);
    const plannedChanges = await target.listChanges();
    const drill = isDrill ? await this.createPublisher(request, store).recordDrill() : null;
    return { ...outcome, plannedChanges, drill };
  }

  private async publishTo(
    request: IStatusEmergencyPublishRequest,
    target: IPublishTarget,
  ): Promise<IPageMoveOutcome> {
    const { clock, httpRequester, pageStoreService, timer, validators } = this.parts;
    const publisher = this.createPublisher(request, target);
    if (request.movedFrom === null) {
      return {
        ...(await publisher.publish(request.isPlain)),
        copiedCount: 0,
        copiedFrom: null,
        missingKeys: [],
      };
    }
    if (!request.isDryRun) await pageStoreService.assertFits(target, request.storeAddress);
    const { publicUrl } = request.movedFrom;
    return new PageMoveService(validators.siteModel, clock, timer).move({
      publisher: { publish: () => publisher.publish(request.isPlain) },
      ...{ target, targetAddress: request.storeAddress },
      oldStore: this.openOldStore(request.movedFrom),
      publicSource:
        publicUrl === null ? null : new PublicPageSourceService(publicUrl, httpRequester),
    });
  }

  /** Reads the store a page leaves. It is opened by the first read, so that a wrong key is only a warning. */
  private openOldStore({ directory, storeAddress }: IStatusPagePlaces): IOldPageStore | null {
    if (storeAddress === null) return null;
    let opened: IPublishTarget | null = null;
    const open = (): IPublishTarget =>
      (opened ??= this.parts.pageStoreService.open(storeAddress, directory, () => undefined));
    return {
      address: storeAddress,
      readBytes: async (key) => open().readBytes(key),
      list: async (prefix) => open().list(prefix),
    };
  }

  private openStore({
    directory,
    onDiagnostic,
    storeAddress,
  }: IStatusEmergencyRequest): IPublishTarget {
    return this.parts.pageStoreService.open(storeAddress, directory, onDiagnostic);
  }

  private createPublisher(
    { commandArguments, publishArguments }: IStatusEmergencyRequest,
    target: IPublishTarget,
  ): EmergencyPublishService {
    const { generator, statusModule, validators } = this.parts;
    return statusModule.createEmergencyPublisher({
      ...{ target, validators },
      settings: { generator, commandArguments, publishArguments },
    });
  }
}
