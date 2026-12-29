import type { IClock } from '@stainlex/writer-kit';

import { PublishResult } from '../enums/publish-result.enum.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishOutcome } from '../interfaces/i-publish-outcome.js';
import type { IPublishPassServices } from '../interfaces/i-publish-pass-services.js';
import type { IPublishPlan } from '../interfaces/i-publish-plan.js';
import type { IPublishSettings } from '../interfaces/i-publish-settings.js';
import type { IPublishStart } from '../interfaces/i-publish-start.js';
import type { ISiteEdition } from '../interfaces/i-site-edition.js';
import { resolveNextSerial } from './resolve-next-serial.function.js';

/**
 * Publishes the page once (F50, design part 1 §5.1): right after a change, and once a minute.
 *
 * @remarks
 * **It can be stopped anywhere and run again.** The files are written in an order in which every page a reader gets is
 * whole, `publish.json` makes them count, and `live.json` tells the open pages. The start is noted in the database. After
 * a pass that did not get to its end, the next one looks at the store itself and writes again whatever is not as
 * `publish.json` says.
 *
 * **A serial number is used for one drawing of the page only.** An open page takes two pages with the same number for the
 * same page. A reader may have opened a page of a pass that was stopped, so the next pass takes a new number, even when
 * nothing was committed. {@link resolveNextSerial} says how it stays above numbers this writer cannot see.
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
   * @returns how it ended.
   * @throws {PublishFailedException} when the store failed. Readers keep the last good page.
   * @throws {ModelTooNewException} when a newer stainlex published the page. Nothing was written.
   */
  async publish(): Promise<IPublishOutcome> {
    const start = await this.readStart();
    const { manifest } = start.state;
    if (manifest === null || !(await this.isUnchanged(start, manifest))) {
      return this.publishAnew(start);
    }
    await this.services.manifests.confirm(manifest.serial, 'admin');
    return { result: PublishResult.unchanged, serial: manifest.serial };
  }

  /** Reads the store, the page and the note of the last pass. */
  private async readStart(): Promise<IPublishStart> {
    const { contents, manifests, notes, writes } = this.services;
    const { pageId } = this.settings;
    const state = await manifests.readState();
    const emergencyFileIds = await writes.listEmergencyFileIds();
    const content = await contents.readContent(pageId, this.clock.now().getTime());
    const note = await notes.readNote(pageId);
    const publishedSerial = state.manifest?.serial ?? 0;
    return {
      state,
      emergencyFileIds,
      content,
      lastSerial: Math.max(publishedSerial, note.serial),
      isStoreAsListed: note.passStartedAt === null && publishedSerial >= note.serial,
    };
  }

  /** Tells whether the published edition, drawn again from the page as it is now, gives the same files. */
  private async isUnchanged(start: IPublishStart, manifest: IPublishManifest): Promise<boolean> {
    if (!start.isStoreAsListed) return false;
    const plan = await this.drawPlan(start, manifest);
    return this.services.plans.isPublished(plan, manifest);
  }

  /** Publishes the page under the next serial number. */
  private async publishAnew(start: IPublishStart): Promise<IPublishOutcome> {
    const { manifests, notes, writes } = this.services;
    const { pageId } = this.settings;
    const { revision } = start.content.rows.page;
    const serial = resolveNextSerial(start.lastSerial, this.clock.now().getTime());
    const edition = { serial, changedAtMs: this.resolveChangedAt(start) };
    const plan = await this.drawPlan(start, edition);

    await notes.noteStart(pageId, serial);
    const storedTags = start.isStoreAsListed ? null : await writes.listEntityTags();
    const isCommitted = await manifests.commit(
      {
        ...edition,
        writer: 'admin',
        generator: this.settings.generator,
        adminRevision: revision,
        site: plan.site,
        files: await this.writePlan(plan, start.state.manifest, storedTags),
      },
      start.state.entityTag,
    );
    if (!isCommitted) return { result: PublishResult.overtaken, serial };
    await notes.noteEnd(pageId, revision);
    await manifests.confirm(serial, 'admin');
    return { result: PublishResult.published, serial };
  }

  /** Writes the files that differ, and lists them all for `publish.json`. */
  private async writePlan(
    plan: IPublishPlan,
    manifest: IPublishManifest | null,
    storedTags: ReadonlyMap<string, string> | null,
  ): Promise<IPublishManifest['files']> {
    const { plans, writes } = this.services;
    const writtenTags = await writes.writeFiles(plans.selectWrites(plan, manifest, storedTags));
    return Object.fromEntries(
      plan.files
        .map(({ key, sha256 }) => {
          const entityTag = writtenTags.get(key) ?? manifest?.files[key]?.entityTag ?? '';
          return [key, { sha256, entityTag }] as const;
        })
        .sort(([first], [second]) => (first < second ? -1 : 1)),
    );
  }

  /** Draws the page as it is now for one edition of it. */
  private drawPlan(
    { content, emergencyFileIds }: IPublishStart,
    { changedAtMs, serial }: Pick<ISiteEdition, 'changedAtMs' | 'serial'>,
  ): Promise<IPublishPlan> {
    const { mapper, plans } = this.services;
    const { days, figures, rows } = content;
    const { publicUrl } = this.settings;
    const edition = { serial, changedAtMs, publicUrl, emergencyFileIds };
    return plans.drawPlan(mapper.mapSiteModel({ rows, days, figures, edition }));
  }

  /**
   * Works out when the data last changed. It comes from the change log and not from the pass, so a pass that runs again
   * draws the same page, and it never goes back.
   */
  private resolveChangedAt({ content, state }: IPublishStart): number {
    const publishedMs = state.manifest?.changedAtMs ?? null;
    const writtenMs = content.lastWrittenAtMs ?? publishedMs ?? this.clock.now().getTime();
    return Math.max(writtenMs, publishedMs ?? 0);
  }
}
