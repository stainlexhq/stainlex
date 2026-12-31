import type { ILiveDocument } from '../interfaces/i-live-document.js';
import type { IPublishEdition, IPublishEditionServices } from '../interfaces/i-publish-edition.js';
import type { IPublishManifest } from '../interfaces/i-publish-manifest.js';
import type { IPublishPlan } from '../interfaces/i-publish-plan.js';
import type { IPublishStart } from '../interfaces/i-publish-start.js';
import { listImageKeys } from './list-image-keys.function.js';

/** A serial number that was taken. */
interface IClaimedNumber {
  serial: number;
  /** Whether nobody published since the round began. */
  isCurrent: boolean;
}

/**
 * Takes the steps of a publishing pass that must be the same for every writer, the admin and the command line alike (F50,
 * design part 1 §5.1, steps 4, 5 and 7): two writers get on with each other only because both take them, in this order.
 */
export class PublishEditionService {
  /** @param services - do the steps. */
  constructor(private readonly services: IPublishEditionServices) {}

  /**
   * Takes the serial number of the next edition, before anything a reader sees is written.
   *
   * @param start - what the store held when the round began.
   * @param ownSerials - the numbers of this pass. The new one is added.
   * @returns the number, and whether the round may go on: not when somebody published since it began, as the number may then
   *   be one that a pass used and gave back.
   * @throws {PublishFailedException} when the store fails.
   */
  async claimNumber(
    { lastSerial, state }: Pick<IPublishStart, 'lastSerial' | 'state'>,
    ownSerials: Set<number>,
  ): Promise<IClaimedNumber> {
    const serial = await this.services.numbers.claim(lastSerial);
    ownSerials.add(serial);
    return { serial, isCurrent: await this.isCurrent(state) };
  }

  /** @returns whether nobody has published since a round began. */
  private async isCurrent({ entityTag: beganWith }: IPublishStart['state']): Promise<boolean> {
    const { entityTag } = await this.services.manifests.readState();
    return entityTag === beganWith;
  }

  /**
   * Writes the files that differ, then `publish.json`.
   *
   * @param start - what the store held when the round began.
   * @param plan - the files as they must be.
   * @param edition - the model they were drawn from, and who makes the edition.
   * @returns what is published now; `null` when somebody else was first, and nothing was committed.
   * @throws {PublishFailedException} when the store fails.
   */
  async writeEdition(
    { listing, state }: Pick<IPublishStart, 'listing' | 'state'>,
    plan: IPublishPlan,
    { model, isTextWithdrawn = false, ...maker }: IPublishEdition,
  ): Promise<IPublishManifest | null> {
    const images = listImageKeys(model);
    const nextKeys = Object.fromEntries(
      plan.files.map(({ key, sha256 }) => {
        const entityTag = state.manifest?.files[key]?.entityTag ?? '';
        return [key, { sha256, entityTag }];
      }),
    );
    const next = { images, files: { ...plan.keptFiles, ...nextKeys } };
    // Before the first write: a page written now loads none of the files that are dropped.
    const dropped = this.services.deletes.noteDropped(
      state.manifest,
      { ...next, isTextWithdrawn },
      listing,
    );
    const writtenTags = await this.services.writes.writeFiles(
      this.services.plans.selectWrites(plan, state.manifest, listing),
      { listing, isCurrent: () => this.isCurrent(state) },
    );
    if (writtenTags === null) return null;
    const files = Object.entries(next.files).map(
      ([key, { entityTag, sha256 }]) =>
        [key, { sha256, entityTag: writtenTags.get(key) ?? entityTag }] as const,
    );
    const manifest = this.services.manifests.createManifest({
      ...{ serial: model.serial, changedAtMs: model.changedAtMs, ...maker, site: plan.site },
      files: Object.fromEntries(files.sort(([first], [second]) => (first < second ? -1 : 1))),
      ...{ images, dropped },
    });
    return (await this.services.manifests.commit(manifest, state.entityTag)) ? manifest : null;
  }

  /**
   * Tells the open pages which edition is live, and ends the passes that led to it.
   *
   * @param serial - the serial number of what is published.
   * @param writer - who says so.
   * @param start - what the store held when the round began.
   * @param ownSerials - the numbers of this pass.
   * @throws {PublishFailedException} when the store fails.
   */
  async announceEdition(
    serial: number,
    writer: ILiveDocument['writer'],
    { endedSerials }: Pick<IPublishStart, 'endedSerials'>,
    ownSerials: ReadonlySet<number>,
  ): Promise<void> {
    await this.services.manifests.confirm(serial, writer);
    // A higher number, which a reader may have seen, must stay known until the published one has passed it.
    const passed = [...endedSerials, ...ownSerials].filter((ended) => ended <= serial);
    await this.services.numbers.release(new Set(passed));
  }
}
