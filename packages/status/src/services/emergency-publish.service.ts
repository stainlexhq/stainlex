import { DomainException } from '@stainlex/diagnostics';
import type { IClock } from '@stainlex/writer-kit';

import { publishTimes } from '../constants/publish-times.constant.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { PublishResult } from '../enums/publish-result.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { ModelTooNewException } from '../exceptions/model-too-new.exception.js';
import { PublishFailedException } from '../exceptions/publish-failed.exception.js';
import type { IDrillRecord } from '../interfaces/i-drill-record.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IEmergencyMerge } from '../interfaces/i-emergency-merge.js';
import type {
  IEmergencyOutcome,
  IEmergencyPublication,
  IEmergencyRehearsal,
} from '../interfaces/i-emergency-outcome.js';
import type { IEmergencyPublishServices } from '../interfaces/i-emergency-publish-services.js';
import type { IEmergencyRequest } from '../interfaces/i-emergency-request.js';
import type { IEmergencySettings } from '../interfaces/i-emergency-settings.js';
import type { IEmergencyRun, IEmergencyStart } from '../interfaces/i-emergency-start.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishPlan } from '../interfaces/i-publish-plan.js';
import type { IPublishRoundOutcome } from '../interfaces/i-publish-round-outcome.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { isFarAhead } from './emergency-fields.function.js';
import { toNpxLine } from './npx-line.function.js';
import { selectOldFiles } from './old-file.service.js';
import { isOwnKey } from './publish-key.function.js';
import { stagesInOrder } from './publish-write.service.js';
import { resolveNextSerial } from './resolve-next-serial.function.js';
import { findForeignFiles, isStoreRight } from './store-standing.function.js';
import { toPlainModel } from './to-plain-model.function.js';

/** A change that fits the page, not yet written. */
interface IPreparedChange {
  file: EmergencyFile;
  run: IEmergencyRun;
  start: IEmergencyStart;
  merge: IEmergencyMerge;
}

/**
 * Puts changes on the page without the admin, its database or any secret but the store's key (F50, design part 1 §5.4).
 *
 * @remarks
 * **The file in `emergency/` is the record.** It is written before anything a reader sees, and whoever publishes next shows
 * it. So a connection that breaks later loses nothing.
 *
 * It takes the same steps as `PublishPassService`, so any number of command lines and the admin may publish at once. What it
 * cannot draw, the pages of incidents and months that have left the model, it lists as it found them, and it deletes no page: only the
 * older models that the admin meant to delete.
 */
export class EmergencyPublishService {
  /**
   * @param services - do the steps.
   * @param clock - the only source of now.
   * @param settings - the version of stainlex, and the command.
   */
  constructor(
    private readonly services: IEmergencyPublishServices,
    private readonly clock: IClock,
    private readonly settings: IEmergencySettings,
  ) {}

  /**
   * Reads the page as it is now, with the changes in `emergency/` that nobody has published yet. It writes nothing.
   *
   * @returns the page: its components, its events and its zone, which a person names in a change.
   * @throws {ModelTooNewException} when a newer stainlex published the page.
   * @throws {PublishFailedException} when the store cannot be read, or holds no page.
   */
  readPage(): Promise<ISiteModel> {
    return this.nameNewerVersion(this.settings.commandArguments, async () => {
      const { files, listing, model } = await this.readSettledStart(createRun());
      const storedIds = listing.emergencyFileIds;
      const nowMs = this.clock.now().getTime();
      return this.services.merges.merge({ model, files, storedIds, nowMs }).model;
    });
  }

  /**
   * Makes a change and publishes it.
   *
   * @param request - the change.
   * @returns what came of it. When something failed after the change was on record, the outcome says so: the command must not
   *   be run a second time, only {@link publish}.
   * @throws {EmergencyFieldRefusedException} when it holds something that must not be public.
   * @throws {ChangeRefusedException} when it does not fit the page as it is.
   * @throws {TargetMissingException} when its incident or a component is not on the page.
   * @throws {ModelTooNewException} when a newer stainlex published the page.
   * @throws {PublishFailedException} when the store failed before the change was surely on record.
   */
  write(request: IEmergencyRequest): Promise<IEmergencyOutcome> {
    const { commandArguments, publishArguments } = this.settings;
    return this.nameNewerVersion(commandArguments, async () => {
      const { file, merge, run } = await this.prepare(request);
      const publicAddress = toPublicAddress(file, merge.model);
      await this.recordFile(file);
      run.knownFiles.set(file.id, file);
      try {
        // The command itself, run again with another version, would make the change a second time.
        const publication = await this.nameNewerVersion(publishArguments, () =>
          this.runRounds(run),
        );
        return { file, publicAddress, publication, failure: null };
      } catch (error) {
        if (!(error instanceof DomainException)) throw error;
        return { file, publicAddress, publication: null, failure: error };
      }
    });
  }

  /**
   * Finds out what {@link write} would do. It reads all that `write` reads, checks all that it checks, and draws the page. **It
   * writes nothing**; {@link recordDrill} finds out whether the key may write.
   *
   * @param request - the change.
   * @returns the file, and the keys that would be written.
   * @throws as {@link write} does before the change is on record.
   */
  rehearse(request: IEmergencyRequest): Promise<IEmergencyRehearsal> {
    return this.nameNewerVersion(this.settings.commandArguments, async () => {
      const { file, merge, start } = await this.prepare(request);
      const serial = resolveNextSerial(start.lastSerial, this.clock.now().getTime());
      const plan = await this.drawPlan(start, { ...merge.model, serial });
      const planned = this.services.plans.selectWrites(plan, start.state.manifest, start.listing);
      const pageKeys = stagesInOrder.flatMap((stage) =>
        planned.filter((page) => page.stage === stage).map(({ key }) => key),
      );
      const recordKeys = [`emergency/${file.id}.json`, `passes/${String(serial)}.json`];
      return {
        ...{ file, publicAddress: toPublicAddress(file, merge.model) },
        keys: [...recordKeys, ...pageKeys, 'publish.json', 'live.json'],
        waitingFileIds: listWaiting(start, merge.model),
        page: merge.model,
      };
    });
  }

  /**
   * Ends a drill: leaves its time in the store, which shows that the key may write.
   *
   * @returns the record, which no page shows.
   * @throws {DrillFailedException} when the store cannot be written to.
   */
  recordDrill(): Promise<IDrillRecord> {
    return this.services.files.recordDrill(this.clock.now().getTime());
  }

  /**
   * Publishes the page with every change in `emergency/` it lacks: after a connection broke, or when somebody else's stopped.
   *
   * @param isPlain - whether to leave out the team's own CSS, header and footer. They stay out until the admin publishes,
   *   which has them in its database.
   * @returns how it ended. A page that lacks nothing is only confirmed.
   * @throws {ModelTooNewException} when a newer stainlex published the page.
   * @throws {PublishFailedException} when the store failed. Readers keep the last good page.
   */
  publish(isPlain = false): Promise<IEmergencyPublication> {
    return this.nameNewerVersion(this.settings.commandArguments, () =>
      this.runRounds(createRun(), isPlain),
    );
  }

  /** Puts the change on record. It is taken off again when its time shows that this machine's clock is far ahead. */
  private async recordFile(file: EmergencyFile): Promise<void> {
    const { files } = this.services;
    await files.recordFile(file);
    if (!(await files.isDatedAhead(file))) return;
    await files.withdrawFile(file);
    throw new ChangeRefusedException(ChangeRefusal.clockAhead);
  }

  /** Reads the page, makes the file, and finds out whether it fits. Nothing is written. */
  private async prepare(request: IEmergencyRequest): Promise<IPreparedChange> {
    const run = createRun();
    const start = await this.readSettledStart(run);
    const nowMs = this.clock.now().getTime();
    assertClockRight(start, nowMs);
    const file = this.services.files.createFile(request, start, nowMs);
    const merge = this.services.merges.merge({
      ...{ model: start.model, nowMs, files: [...start.files, file] },
      storedIds: [...start.listing.emergencyFileIds, file.id],
    });
    const refusal = merge.refusals.get(file.id);
    if (refusal !== undefined) throw refusal;
    return { file, run, start, merge };
  }

  /** Reads the page, again when somebody publishes during the read. */
  private async readSettledStart(run: IEmergencyRun): Promise<IEmergencyStart> {
    for (let round = 1; round <= publishTimes.maximumRounds; round += 1) {
      const start = await this.services.starts.readStart(run);
      if (start !== null) return start;
    }
    throw new PublishFailedException('read the page', 'it changed during every read.');
  }

  /** Publishes, and starts again while others publish too. */
  private async runRounds(
    { knownFiles }: IEmergencyRun,
    isPlain = false,
  ): Promise<IEmergencyPublication> {
    let waitingFileIds: readonly string[] = [];
    let page: ISiteModel | null = null;
    const outcome = await this.services.contention.runRounds(async (ownSerials) => {
      const start = await this.services.starts.readStart({ ownSerials, knownFiles });
      if (start === null) {
        const { overtaken } = PublishResult;
        return { result: overtaken, serial: 0, isSettled: false, diagnostics: [] };
      }
      const merge = this.services.merges.merge({
        ...{ model: start.model, files: start.files },
        ...{ storedIds: start.listing.emergencyFileIds, nowMs: this.clock.now().getTime() },
      });
      const model = isPlain ? toPlainModel(merge.model) : merge.model;
      const isChanged = merge.isChanged || start.isStateForgotten || model !== merge.model;
      waitingFileIds = listWaiting(start, model);
      page = model;
      const isSameDay = model.days.lastDay === start.model.days.lastDay;
      const isLeft = !isChanged && isSameDay && isStoreRight(start, start.state.manifest);
      return isLeft ? this.confirm(start, ownSerials) : this.writePage(start, model, ownSerials);
    });
    return { ...outcome, waitingFileIds, page };
  }

  /** Tells the open pages that what they show is still so. */
  private async confirm(
    start: IEmergencyStart,
    ownSerials: ReadonlySet<number>,
  ): Promise<IPublishRoundOutcome> {
    const { manifest } = start.state;
    const { serial } = manifest;
    await this.services.editions.announceEdition(serial, 'cli', start, ownSerials);
    await this.services.deletes.deleteWithdrawn(manifest, start.listing);
    return { result: PublishResult.unchanged, serial, isSettled: true, diagnostics: [] };
  }

  /** Publishes the page under the next serial number. */
  private async writePage(
    start: IEmergencyStart,
    merged: ISiteModel,
    ownSerials: Set<number>,
  ): Promise<IPublishRoundOutcome> {
    const { deletes, editions, writes } = this.services;
    const { isCurrent, serial } = await editions.claimNumber(start, ownSerials);
    const manifest = isCurrent ? await this.commit(start, { ...merged, serial }) : null;
    if (manifest === null) {
      return { result: PublishResult.overtaken, serial, isSettled: false, diagnostics: [] };
    }
    await editions.announceEdition(serial, 'cli', start, ownSerials);
    await deletes.deleteWithdrawn(manifest, start.listing);
    const seenIds = new Set(start.listing.emergencyFileIds);
    const isSettled = (await writes.listEmergencyFileIds()).every((id) => seenIds.has(id));
    const diagnostics = findForeignFiles(start);
    return { result: PublishResult.published, serial, isSettled, diagnostics };
  }

  /** Draws, writes and commits one edition. @returns what is published now; `null` when somebody else was first. */
  private async commit(
    start: IEmergencyStart,
    model: ISiteModel,
  ): Promise<IPublishManifest | null> {
    const plan = await this.drawPlan(start, model);
    const { generator } = this.settings;
    const { adminChangeMark } = start.state.manifest;
    const edition = { writer: 'cli', generator, adminChangeMark, model } as const;
    return this.services.editions.writeEdition(start, plan, edition);
  }

  /** Draws the page. What only the admin can draw stays as `publish.json` lists it. */
  private drawPlan({ state }: IEmergencyStart, model: ISiteModel): Promise<IPublishPlan> {
    const keptFiles = selectOldFiles(state.manifest.files);
    return this.services.plans.drawPlan(model, {
      files: [],
      keptFiles,
      isChanged: false,
    });
  }

  /** Does something, and gives the line to run when the page is of a newer version. */
  private async nameNewerVersion<TResult>(
    commandArguments: readonly string[],
    run: () => Promise<TResult>,
  ): Promise<TResult> {
    try {
      return await run();
    } catch (error) {
      if (!(error instanceof ModelTooNewException)) throw error;
      const { foundVersion, generator, knownVersion } = error;
      const line = toNpxLine(generator, commandArguments);
      throw new ModelTooNewException(foundVersion, knownVersion, generator, line);
    }
  }
}

/**
 * Refuses a machine whose clock is more than a day behind that of the store: nobody would know when the change was made. Only
 * files of stainlex count. In a folder anybody can give a file any time.
 */
function assertClockRight({ listing, state }: IEmergencyStart, nowMs: number): void {
  const storedMs = [...listing.files.values()]
    .filter(({ key }) => key in state.manifest.files || isOwnKey(key))
    .map(({ modifiedAt }) => modifiedAt.getTime());
  if (storedMs.some((atMs) => isFarAhead(atMs, nowMs))) {
    throw new ChangeRefusedException(ChangeRefusal.clockBehind);
  }
}

/** @returns what a command remembers, at its beginning. */
function createRun(): IEmergencyRun {
  return { ownSerials: new Set(), knownFiles: new Map() };
}

/** @returns the files that are in the store and not on the page. */
function listWaiting({ listing }: IEmergencyStart, { emergencyIds }: ISiteModel): string[] {
  const heldIds = new Set(emergencyIds);
  return listing.emergencyFileIds.filter((id) => !heldIds.has(id));
}

/** @returns the whole address at which readers see a change, to give to a person. */
function toPublicAddress({ incidentId }: EmergencyFile, { page }: ISiteModel): string {
  return incidentId === null ? page.url : `${page.url}/incidents/${incidentId}`;
}
