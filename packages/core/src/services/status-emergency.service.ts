import {
  DryRunPublishTarget,
  type EmergencyPublishService,
  type IPublishTarget,
  PageMoveService,
  PublicPageSourceService,
} from '@stainlex/status';

import type { IStatusEmergencyParts } from '../interfaces/i-status-emergency-parts.js';
import type { IStatusEmergencyPublishOutcome } from '../interfaces/i-status-emergency-publish-outcome.js';
import type {
  IStatusEmergencyPublishRequest,
  IStatusEmergencyRequest,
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
    const { isDryRun } = request;
    const { clock } = this.parts;
    const store = this.openStore(request);
    if (!isDryRun) return { ...(await this.publishTo(request, store)), plannedChanges: null };
    const target = new DryRunPublishTarget(store, clock);
    const outcome = await this.publishTo(request, target);
    return { ...outcome, plannedChanges: await target.listChanges() };
  }

  private async publishTo(
    request: IStatusEmergencyPublishRequest,
    target: IPublishTarget,
  ): Promise<Omit<IStatusEmergencyPublishOutcome, 'plannedChanges'>> {
    const { clock, httpRequester, pageStoreService, validators } = this.parts;
    const publisher = this.createPublisher(request, target);
    if (request.movedFrom === null) {
      return { ...(await publisher.publish()), copiedCount: 0, missingKeys: [] };
    }
    if (!request.isDryRun) await pageStoreService.assertFits(target, request.storeAddress);
    const source = new PublicPageSourceService(request.movedFrom, httpRequester);
    return new PageMoveService(validators.siteModel, clock).move({ source, target, publisher });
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
