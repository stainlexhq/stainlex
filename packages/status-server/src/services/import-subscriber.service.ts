import { ChangeActorKind, SubscriberChannel, SubscriberState } from '@stainlex/status';

import { importRules, subscribersAtOnce } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import { ImportQuestionOpenException } from '../exceptions/import-question-open.exception.js';
import type { IArrivingSubscriber } from '../interfaces/i-arriving-subscriber.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type {
  IImportedSubscribers,
  IImportSubscriberParts,
} from '../interfaces/i-imported-subscribers.js';
import type { IStatuspageSubscriber } from '../interfaces/i-statuspage-subscriber.js';
import type { ImportLeaverService } from './import-leaver.service.js';
import { findStatuspageChannel, readStatuspageAddress } from './statuspage-person.function.js';
import { countArriving, toSubscriberImportLine } from './subscriber-import-line.function.js';

/** The lists of people who come over. Whoever moved from one to the other while they were read is in both, and stays set aside. */
const comingKinds = [
  ImportItemKind.quarantinedSubscriber,
  ImportItemKind.activeSubscriber,
] as const;

/** Somebody who comes over, and whether the question of the preview is about them. */
interface IComingPerson {
  person: IArrivingSubscriber;
  isOld: boolean;
}

/** A row of the lists. */
type ComingItem = IImportItem<(typeof comingKinds)[number]>;

/** What a batch of rows gives. */
interface IComingBatch {
  coming: readonly IComingPerson[];
  /** How many have an address that nothing can be sent to. */
  unusableCount: number;
}

/**
 * Brings the subscribers of a Statuspage account over, from the staging table (F50, design part 3 §13, D259).
 *
 * @remarks
 * - **People keep their choices.** Whoever is active there is active here, with the components they chose, and is not asked again.
 *   Those who may have been added without being asked wait for the team's answer.
 * - **Nobody who said no is written to.** Whoever left there is kept out by the hash alone ({@link ImportLeaverService}); whoever
 *   never confirmed is not even read.
 * - **It sends nothing,** and a second run adds only who is new.
 *
 * Import the components first: a person's choice names them.
 */
export class ImportSubscriberService {
  /**
   * @param parts - what it works with.
   * @param leavers - keeps out whoever has left there.
   */
  constructor(
    private readonly parts: IImportSubscriberParts,
    private readonly leavers: ImportLeaverService,
  ) {}

  /**
   * Counts what {@link write} would do now. It writes nothing.
   *
   * @param importId - the import, of which everything is read.
   * @returns how many people become what.
   */
  count(importId: string): Promise<IImportedSubscribers> {
    return this.takeAll(importId, false, null);
  }

  /**
   * Writes the people, then takes out those who left Statuspage since an earlier import.
   *
   * @param importId - the import, of which everything is read.
   * @returns how many people became what.
   * @throws {ImportQuestionOpenException} when nobody has said what becomes of those who may never have been asked.
   */
  async write(importId: string): Promise<IImportedSubscribers> {
    const { arrivals, choices, random, store } = this.parts;
    const [choice, { page }] = await Promise.all([choices.find(importId), arrivals.open(false)]);
    const planned = await this.takeAll(importId, false, choice);
    if (planned.oldCount > 0 && choice === null) {
      throw new ImportQuestionOpenException(planned.oldCount);
    }
    // Before the set-up there is nobody to bring people to.
    if (page === null) return planned;
    if (countArriving(planned.counts) > 0) {
      const actor = { kind: ChangeActorKind.import, id: null };
      const line = toSubscriberImportLine(random, page.id, actor, planned.counts);
      await store.outsideWrites.writeLogged(line, []);
    }
    const imported = await this.takeAll(importId, true, choice);
    await this.leavers.keepOut(importId, page);
    return imported;
  }

  /** Goes through both lists, a batch after the other. */
  private async takeAll(
    importId: string,
    isWritten: boolean,
    choice: OldSubscriberChoice | null,
  ): Promise<IImportedSubscribers> {
    const { arrivals, staging } = this.parts;
    const run = await arrivals.open(isWritten);
    const total: IImportedSubscribers = { counts: run.counts, unusableCount: 0, oldCount: 0 };
    for (const kind of comingKinds) {
      let batch = await staging.list(importId, kind, '', subscribersAtOnce);
      while (batch.length > 0) {
        const { coming, unusableCount } = await this.readBatch(importId, batch, choice);
        const outcomes = await arrivals.take(
          run,
          coming.map(({ person }) => person),
        );
        total.unusableCount += unusableCount;
        total.oldCount += coming.filter(
          ({ isOld }, place) => isOld && isNews(outcomes[place]),
        ).length;
        batch = await staging.list(
          importId,
          kind,
          batch.at(-1)?.externalId ?? '',
          subscribersAtOnce,
        );
      }
    }
    return total;
  }

  /** @returns those of a batch who can come over. Of a channel without an address the report says so by itself. */
  private async readBatch(
    importId: string,
    batch: readonly ComingItem[],
    choice: OldSubscriberChoice | null,
  ): Promise<IComingBatch> {
    const ids = batch.map(({ externalId }) => externalId);
    const goneIds = await this.leavers.findGone(importId, ids);
    const found = batch
      .filter(({ externalId }) => !goneIds.has(externalId))
      .map((item) => this.readItem(item, choice));
    return {
      coming: found.filter((one) => one !== null && one !== 'unusable'),
      unusableCount: found.filter((one) => one === 'unusable').length,
    };
  }

  /** @returns somebody of the lists; `null` for one of whom Statuspage does not say where they are told. */
  private readItem(
    { document, kind }: ComingItem,
    choice: OldSubscriberChoice | null,
  ): IComingPerson | 'unusable' | null {
    const channel = findStatuspageChannel(document);
    if (channel === null) return null;
    const address = readStatuspageAddress(document, channel);
    if (address === null || Number.isNaN(Date.parse(document.created_at))) return 'unusable';
    const isActiveByEmail =
      kind === ImportItemKind.activeSubscriber && channel === SubscriberChannel.email;
    const isOld = isActiveByEmail && document.created_at < importRules.everybodyAskedSince;
    const state = resolveState(channel, kind, isOld && choice !== OldSubscriberChoice.keep);
    return { isOld, person: this.toPerson(document, { address, channel, state }, isOld) };
  }

  /** @returns somebody as they are here, under their id there. Whoever is asked first starts anew, and has seven days from then. */
  private toPerson(
    { components, created_at, id, quarantined_at }: IStatuspageSubscriber,
    place: Pick<IArrivingSubscriber, 'address' | 'channel' | 'state'>,
    isDoubtful: boolean,
  ): IArrivingSubscriber {
    const { clock, consents } = this.parts;
    const nowMs = clock.now().getTime();
    // Their clock may be ahead of ours, and nobody has agreed in the future.
    const createdAt = Math.min(Date.parse(created_at), nowMs);
    const componentIds = components ?? [];
    const proof = consents.createStatuspageProof(createdAt, isDoubtful);
    const isAsked = place.state === SubscriberState.unconfirmed;
    const isSetAside = place.state === SubscriberState.quarantined;
    return {
      ...{ id, ...place, isDoubtful, componentIds, isWholePage: componentIds.length === 0 },
      createdAt: isAsked ? nowMs : createdAt,
      confirmedAt: isAsked ? null : createdAt,
      consent: isAsked ? consents.createQuestion(nowMs, proof.source) : proof,
      quarantinedAt: isSetAside ? readTime(quarantined_at, nowMs) : null,
    };
  }
}

/** @returns a time as Statuspage writes it, or another one when it does not say. */
function readTime(text: string | null, otherwiseMs: number): number {
  const atMs = Date.parse(text ?? '');
  return Number.isNaN(atMs) ? otherwiseMs : atMs;
}

/** @returns whether somebody who gets email comes over by this import. */
function isNews(arrival: SubscriberArrival | undefined): boolean {
  return arrival === SubscriberArrival.added || arrival === SubscriberArrival.asked;
}

/** @returns where the subscription stands here. Without an answer nobody is active who may never have been asked. */
function resolveState(
  channel: SubscriberChannel,
  kind: ImportItemKind,
  isAsked: boolean,
): SubscriberState {
  if (kind === ImportItemKind.quarantinedSubscriber) return SubscriberState.quarantined;
  if (channel !== SubscriberChannel.email) return SubscriberState.held;
  return isAsked ? SubscriberState.unconfirmed : SubscriberState.active;
}
