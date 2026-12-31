import type { IClock } from '@stainlex/writer-kit';

import { PublishResult } from '../enums/publish-result.enum.js';
import type { IOldFiles } from '../interfaces/i-old-files.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishOutcome } from '../interfaces/i-publish-outcome.js';
import type { IPublishPassServices } from '../interfaces/i-publish-pass-services.js';
import type { IPublishRoundOutcome } from '../interfaces/i-publish-round-outcome.js';
import type { IPublishSettings } from '../interfaces/i-publish-settings.js';
import type { IPublishStart } from '../interfaces/i-publish-start.js';
import type { ISiteEdition } from '../interfaces/i-site-edition.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { LinkedPageMapperService } from './linked-page-mapper.service.js';
import { findForeignFiles, isStoreRight } from './store-standing.function.js';
import { toPlainModel } from './to-plain-model.function.js';

/** What a published model says of the changes made without the admin. */
interface ILiveModel extends Pick<ISiteModel, 'emergencyIds'> {
  /** The hash that names it. */
  site: string;
}

/**
 * Publishes the page once (F50, design part 1 §5.1): right after a change, and once a minute.
 *
 * @remarks
 * **It can be stopped anywhere and run again.** The files are written in an order in which every page a reader gets is
 * whole, `publish.json` makes them count, and `live.json` tells the open pages. Each pass lists the store, and writes again
 * whatever is not as `publish.json` says, whoever left it like that.
 *
 * **Two writers** may write over each other's files, since a store has no transaction. `publish.json` lets one of them
 * commit. The other starts again, and writes everything. If it dies first, the next pass of anybody finds the files whose
 * entity tag is not the committed one.
 *
 * **A serial number is used for one drawing of the page only,** as an open page takes two pages with the same number for the
 * same page. `PublishNumberService` lets one writer have each.
 *
 * Run it under the lease `LeaseName.publish`: one at a time for a database.
 */
export class PublishPassService {
  /**
   * The model this process saw live last, with the changes made without the admin that it holds. Their files are deleted, and
   * that alone makes no other page: their ids leave the model with the next change.
   */
  private live: ILiveModel | null = null;

  private readonly linkedPages = new LinkedPageMapperService();

  /**
   * @param services - do the steps.
   * @param clock - the only source of now.
   * @param settings - which page, and where it is read.
   */
  constructor(
    private readonly services: IPublishPassServices,
    private readonly clock: IClock,
    private readonly settings: IPublishSettings,
  ) {}

  /**
   * Runs one pass.
   *
   * @returns how it ended, and what the team should hear of.
   * @throws {PublishFailedException} when the store failed. Readers keep the last good page.
   * @throws {ModelTooNewException} when a newer stainlex published the page. Nothing was written.
   * @throws {DatabaseBehindException} when the database is older than the page. Nothing was written.
   */
  async publish(): Promise<IPublishOutcome> {
    const { contention, intakes } = this.services;
    const outcome = await contention.runRounds((ownSerials) => this.publishRound(ownSerials));
    return { ...outcome, diagnostics: [...intakes.drainReports(), ...outcome.diagnostics] };
  }

  /** Reads the page, and publishes it unless it must not be public yet. */
  private async publishRound(ownSerials: Set<number>): Promise<IPublishRoundOutcome> {
    const { isHeld, starts } = this.services;
    const start = await starts.readStart(this.settings.pageId, ownSerials);
    // Listing a large store takes long, so what was allowed before it may not be any more.
    if (!(await isHeld())) return this.publishRead(start, ownSerials);
    const serial = start.state.manifest?.serial ?? 0;
    return { result: PublishResult.held, serial, isSettled: true, diagnostics: [] };
  }

  /** Publishes the page if it has changed, or if the store is not as it should be. */
  private async publishRead(
    start: IPublishStart,
    ownSerials: Set<number>,
  ): Promise<IPublishRoundOutcome> {
    const { oldFiles, plans } = this.services;
    const { manifest } = start.state;
    const model = this.mapModel(
      start,
      manifest ?? { serial: 0, changedAtMs: 0 },
      this.listPublishedFileIds(start),
    );
    const old = await oldFiles.resolveOldFiles(start, model);
    const isLeft =
      manifest !== null &&
      isOfThisDatabase(manifest, start) &&
      isStoreRight(start, manifest) &&
      !old.isChanged &&
      (await plans.isPublished(model, manifest));
    return isLeft
      ? this.confirm(start, manifest, model, ownSerials)
      : this.write(start, old, ownSerials);
  }

  /** Tells the open pages that what they show is still so. */
  private async confirm(
    start: IPublishStart,
    manifest: IPublishManifest,
    model: ISiteModel,
    ownSerials: ReadonlySet<number>,
  ): Promise<IPublishRoundOutcome> {
    const { revision } = start.content.rows.page;
    const { publishedChangeMark, publishedRevision } = start.note;
    const { adminChangeMark = null } = manifest;
    if (revision !== publishedRevision || adminChangeMark !== publishedChangeMark) {
      await this.services.notes.noteEnd(this.settings.pageId, revision, adminChangeMark);
    }
    await this.finish(start, manifest, model, ownSerials);
    const { serial } = manifest;
    return { result: PublishResult.unchanged, serial, isSettled: true, diagnostics: [] };
  }

  /** Publishes the page under the next serial number. */
  private async write(
    start: IPublishStart,
    old: IOldFiles,
    ownSerials: Set<number>,
  ): Promise<IPublishRoundOutcome> {
    const { editions, writes } = this.services;
    const { isCurrent, serial } = await editions.claimNumber(start, ownSerials);
    const model = this.mapModel(
      start,
      { serial, changedAtMs: this.resolveChangedAt(start) },
      start.listing.emergencyFileIds,
    );
    const manifest = isCurrent ? await this.commit(start, old, model) : null;
    if (manifest === null) {
      return { result: PublishResult.overtaken, serial, isSettled: false, diagnostics: [] };
    }
    await this.finish(start, manifest, model, ownSerials);
    const heldIds = new Set(start.listing.emergencyFileIds);
    const isSettled = (await writes.listEmergencyFileIds()).every((id) => heldIds.has(id));
    const diagnostics = findForeignFiles(start);
    return { result: PublishResult.published, serial, isSettled, diagnostics };
  }

  /** Draws, writes and commits one edition. @returns what is published now; `null` when somebody else was first. */
  private async commit(
    start: IPublishStart,
    old: IOldFiles,
    model: ISiteModel,
  ): Promise<IPublishManifest | null> {
    const { editions, notes, plans } = this.services;
    const { generator, pageId } = this.settings;
    const { revision } = start.content.rows.page;
    const plan = await plans.drawPlan(model, old);
    await notes.noteStart(pageId, model.serial);
    const { lastChangeMark: adminChangeMark } = start.content;
    const maker = { writer: 'admin', generator, adminChangeMark } as const;
    const { isTextWithdrawn } = old;
    const manifest = await editions.writeEdition(start, plan, { ...maker, model, isTextWithdrawn });
    if (manifest !== null) await notes.noteEnd(pageId, revision, adminChangeMark);
    return manifest;
  }

  /** Does what follows when it is settled what is published: steps 6 and 7. */
  private async finish(
    start: IPublishStart,
    manifest: IPublishManifest,
    { emergencyIds }: ISiteModel,
    ownSerials: ReadonlySet<number>,
  ): Promise<void> {
    this.live = { site: manifest.site, emergencyIds };
    await this.services.deletes.deleteUnpublished(manifest, start);
    await this.services.editions.announceEdition(manifest.serial, 'admin', start, ownSerials);
    await this.services.deletes.deleteHeldFiles(emergencyIds, start.listing);
  }

  /** @returns the ids of the files that are in the store, or were until this process deleted them. */
  private listPublishedFileIds({ listing, state }: IPublishStart): readonly string[] {
    const isKnownModel = this.live?.site === state.manifest?.site;
    const heldIds = isKnownModel ? (this.live?.emergencyIds ?? []) : [];
    return [...listing.emergencyFileIds, ...heldIds];
  }

  /** Makes the public model of the page as it is now for one edition of it. */
  private mapModel(
    { content }: IPublishStart,
    { changedAtMs, serial }: Pick<ISiteEdition, 'changedAtMs' | 'serial'>,
    emergencyFileIds: readonly string[],
  ): ISiteModel {
    const { isPlain, publicUrl, signUp } = this.settings;
    const edition = { serial, changedAtMs, publicUrl, signUp, emergencyFileIds };
    const model = this.services.mapper.mapSiteModel({ ...content, edition });
    return isPlain === true ? toPlainModel(model) : model;
  }

  /**
   * Works out when the data last changed. It comes from the change log and the reads of other status pages, and not from the
   * pass, so a pass that runs again draws the same page. It never goes back, but for a time that is yet to come, which only a
   * wrong clock can have written.
   */
  private resolveChangedAt({ content, state }: IPublishStart): number {
    const publishedMs = state.manifest?.changedAtMs ?? null;
    const nowMs = this.clock.now().getTime();
    const writtenMs = content.lastWrittenAtMs ?? publishedMs ?? nowMs;
    const isAfterCommand = state.manifest?.writer === 'cli';
    const linkedMs = this.linkedPages.findNewestChange(content, isAfterCommand);
    return Math.min(Math.max(writtenMs, linkedMs, publishedMs ?? 0), nowMs);
  }
}

/**
 * Tells whether `publish.json` speaks for this database. After a command line has published, and after a restore, the admin
 * writes it once even if the page is the same: the changes made without the admin are deleted then, and only the change it names
 * tells an old copy of the database, which lacks them, from this one.
 */
function isOfThisDatabase(
  { writer }: IPublishManifest,
  { editionRevision }: Pick<IPublishStart, 'editionRevision'>,
): boolean {
  return writer === 'admin' && editionRevision !== null;
}
