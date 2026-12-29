import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { IClock } from '@stainlex/writer-kit';

import { PublishResult } from '../enums/publish-result.enum.js';
import type { IOldFiles } from '../interfaces/i-old-files.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishOutcome } from '../interfaces/i-publish-outcome.js';
import type { IPublishPassServices } from '../interfaces/i-publish-pass-services.js';
import type { IPublishPlan } from '../interfaces/i-publish-plan.js';
import type { IPublishRoundOutcome } from '../interfaces/i-publish-round-outcome.js';
import type { IPublishSettings } from '../interfaces/i-publish-settings.js';
import type { IPublishStart } from '../interfaces/i-publish-start.js';
import type { ISiteEdition } from '../interfaces/i-site-edition.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { listImageKeys } from './list-image-keys.function.js';

/** How many files an alert names. */
const namedFileCount = 5;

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
   */
  publish(): Promise<IPublishOutcome> {
    return this.services.contention.runRounds((ownSerials) => this.publishRound(ownSerials));
  }

  /** Publishes the page if it has changed, or if the store is not as it should be. */
  private async publishRound(ownSerials: Set<number>): Promise<IPublishRoundOutcome> {
    const { oldFiles, plans, starts } = this.services;
    const start = await starts.readStart(this.settings.pageId, ownSerials);
    const { manifest } = start.state;
    const model = this.mapModel(start, manifest ?? { serial: 0, changedAtMs: 0 });
    const old = await oldFiles.resolveOldFiles(start, model);
    const isLeft =
      manifest !== null &&
      isStoreRight(start, manifest, ownSerials) &&
      !old.isChanged &&
      (await plans.isPublished(model, manifest));
    return isLeft ? this.confirm(start, manifest, ownSerials) : this.write(start, old, ownSerials);
  }

  /** Tells the open pages that what they show is still so. */
  private async confirm(
    start: IPublishStart,
    manifest: IPublishManifest,
    ownSerials: ReadonlySet<number>,
  ): Promise<IPublishRoundOutcome> {
    const { revision } = start.content.rows.page;
    if (revision !== start.note.publishedRevision) {
      await this.services.notes.noteEnd(this.settings.pageId, revision);
    }
    await this.finish(start, manifest, ownSerials);
    const { serial } = manifest;
    return { result: PublishResult.unchanged, serial, isSettled: true, diagnostics: [] };
  }

  /** Publishes the page under the next serial number. */
  private async write(
    start: IPublishStart,
    old: IOldFiles,
    ownSerials: Set<number>,
  ): Promise<IPublishRoundOutcome> {
    const { manifests, numbers, writes } = this.services;
    const serial = await numbers.claim(start.lastSerial);
    ownSerials.add(serial);
    // Without this, the number may be one that a pass used and gave back since the start was read.
    const { entityTag } = await manifests.readState();
    const manifest =
      entityTag === start.state.entityTag ? await this.commit(start, old, serial) : null;
    if (manifest === null) {
      return { result: PublishResult.overtaken, serial, isSettled: false, diagnostics: [] };
    }
    await this.finish(start, manifest, ownSerials);
    const heldIds = new Set(start.listing.emergencyFileIds);
    const isSettled = (await writes.listEmergencyFileIds()).every((id) => heldIds.has(id));
    const diagnostics = findForeignFiles(start);
    return { result: PublishResult.published, serial, isSettled, diagnostics };
  }

  /** Draws, writes and commits one edition. @returns what is published now; `null` when somebody else was first. */
  private async commit(
    start: IPublishStart,
    old: IOldFiles,
    serial: number,
  ): Promise<IPublishManifest | null> {
    const { manifests, notes, plans } = this.services;
    const { pageId } = this.settings;
    const model = this.mapModel(start, { serial, changedAtMs: this.resolveChangedAt(start) });
    const plan = await plans.drawPlan(model, old);
    await notes.noteStart(pageId, serial);
    const manifest = await this.writeFiles(start, plan, model);
    if (!(await manifests.commit(manifest, start.state.entityTag))) return null;
    await notes.noteEnd(pageId, start.content.rows.page.revision);
    return manifest;
  }

  /** Writes the files that differ, and lists them all for `publish.json`. */
  private async writeFiles(
    start: IPublishStart,
    plan: IPublishPlan,
    { changedAtMs, page, serial }: ISiteModel,
  ): Promise<IPublishManifest> {
    const { deletes, manifests, plans, writes } = this.services;
    const { content, listing, state } = start;
    const images = listImageKeys(page);
    const nextKeys = Object.fromEntries(
      plan.files.map(({ key, sha256 }) => {
        const entityTag = state.manifest?.files[key]?.entityTag ?? '';
        return [key, { sha256, entityTag }];
      }),
    );
    const next = { images, files: { ...plan.keptFiles, ...nextKeys } };
    // Before the first write: a page written now loads none of the files that are dropped.
    const dropped = deletes.noteDropped(state.manifest, next, listing);
    const writtenTags = await writes.writeFiles(plans.selectWrites(plan, state.manifest, listing));
    const files = Object.entries(next.files).map(
      ([key, { entityTag, sha256 }]) =>
        [key, { sha256, entityTag: writtenTags.get(key) ?? entityTag }] as const,
    );
    return manifests.createManifest({
      serial,
      changedAtMs,
      writer: 'admin',
      generator: this.settings.generator,
      adminRevision: content.rows.page.revision,
      site: plan.site,
      files: Object.fromEntries(files.sort(([first], [second]) => (first < second ? -1 : 1))),
      images,
      dropped,
    });
  }

  /** Does what follows when it is settled what is published: steps 6 and 7. */
  private async finish(
    start: IPublishStart,
    manifest: IPublishManifest,
    ownSerials: ReadonlySet<number>,
  ): Promise<void> {
    const { deletes, manifests, numbers } = this.services;
    await deletes.deleteUnpublished(manifest, start);
    const seenTag = start.listing.files.get('live.json')?.entityTag ?? null;
    await manifests.confirm(manifest.serial, 'admin', seenTag);
    // A higher number, which a reader may have seen, must stay known until the published one has passed it.
    const passed = [...start.endedSerials, ...ownSerials].filter(
      (serial) => serial <= manifest.serial,
    );
    await numbers.release(new Set(passed));
  }

  /** Makes the public model of the page as it is now for one edition of it. */
  private mapModel(
    { content, listing }: IPublishStart,
    { changedAtMs, serial }: Pick<ISiteEdition, 'changedAtMs' | 'serial'>,
  ): ISiteModel {
    const { days, figures, rows } = content;
    const { isPlain, publicUrl } = this.settings;
    const { emergencyFileIds } = listing;
    const edition = { serial, changedAtMs, publicUrl, emergencyFileIds };
    const model = this.services.mapper.mapSiteModel({ rows, days, figures, edition });
    const noCustomTexts = { customCss: null, customHeaderHtml: null, customFooterHtml: null };
    return isPlain === true ? { ...model, page: { ...model.page, ...noCustomTexts } } : model;
  }

  /**
   * Works out when the data last changed. It comes from the change log and not from the pass, so a pass that runs again
   * draws the same page. It never goes back, but for a time that is yet to come, which only a wrong clock can have written.
   */
  private resolveChangedAt({ content, state }: IPublishStart): number {
    const publishedMs = state.manifest?.changedAtMs ?? null;
    const nowMs = this.clock.now().getTime();
    const writtenMs = content.lastWrittenAtMs ?? publishedMs ?? nowMs;
    return Math.min(Math.max(writtenMs, publishedMs ?? 0), nowMs);
  }
}

/**
 * Tells whether the store needs no writing: it holds what `publish.json` lists, and no reader can have seen a higher number.
 * While another writer is at work it need not, as that one commits, or starts again and puts it right.
 */
function isStoreRight(
  { changedKeys, isLastPassEnded, isOtherAtWork, lastSerial }: IPublishStart,
  manifest: IPublishManifest,
  ownSerials: ReadonlySet<number>,
): boolean {
  const isAsListed = changedKeys.length === 0 && lastSerial <= manifest.serial;
  return isLastPassEnded && (isAsListed || (isOtherAtWork && ownSerials.size === 0));
}

/**
 * Reports files that were changed and that no pass can have changed: each leaves its file in `passes/` until it has ended.
 *
 * @returns one warning, or nothing.
 */
function findForeignFiles({
  changedKeys,
  isLastPassEnded,
  listing,
}: IPublishStart): readonly IDiagnostic[] {
  if (changedKeys.length === 0 || listing.openPasses.length > 0 || !isLastPassEnded) return [];
  const named = changedKeys.slice(0, namedFileCount).join(', ');
  const others = changedKeys.length - namedFileCount;
  return [
    {
      code: 'Status/ForeignFile',
      severity: DiagnosticSeverity.warning,
      message: `Somebody else changed or deleted published files of the status page: ${named}${others > 0 ? ` and ${String(others)} more` : ''}. They were put back. If nobody of your team did it, give the store of publishTo a new key.`,
      location: { spec: null, config: null, surface: null },
      target: null,
      fix: null,
    },
  ];
}
