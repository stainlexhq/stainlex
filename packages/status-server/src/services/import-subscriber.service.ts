import { ChangeActorKind, type ILease, SubscriberChannel, SubscriberState } from '@stainlex/status';

import { importRules, subscribersAtOnce } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import { ImportQuestionOpenException } from '../exceptions/import-question-open.exception.js';
import type { IArrivalRun, IArrivingSubscriber } from '../interfaces/i-arriving-subscriber.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type {
  IImportedSubscribers,
  IImportSubscriberParts,
} from '../interfaces/i-imported-subscribers.js';
import type { IStatuspageSubscriber } from '../interfaces/i-statuspage-subscriber.js';
import type { ImportLeaverService } from './import-leaver.service.js';
import { findStatuspageChannel, readStatuspageAddress } from './statuspage-person.function.js';
import { countArriving, toSubscriberImportLine } from './subscriber-import-line.function.js';

/** From when on Statuspage asked everybody. */
const everybodyAskedSinceMs = Date.parse(importRules.everybodyAskedSince);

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

/** Where somebody is told, and of what. */
type ComingPlace = Pick<
  IArrivingSubscriber,
  'address' | 'channel' | 'componentIds' | 'isWholePage' | 'state'
>;

/** One way through the lists. */
interface IComingPass {
  importId: string;
  /** Is called before each piece is written, and throws when the import may not go on; `null` when people are only counted. */
  beforeWrite: (() => Promise<void>) | null;
  run: IArrivalRun;
  /** What was answered about those who may never have been asked; `null` for nothing. */
  choice: OldSubscriberChoice | null;
  /** The components and groups that are here, or come over with the same import. */
  parts: ReadonlyMap<string, IPart>;
}

/** A component or a group. */
interface IPart {
  /** The group it has at Statuspage; `null` without one, and for what is only here. */
  groupId: string | null;
  isGroup: 0 | 1;
  /** Whether this import has read it; else it is only here. */
  isRead: 0 | 1;
}

/** The same with its id. */
interface IPartRow extends Pick<IImportItem, 'externalId'>, IPart {}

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
   * Counts what {@link write} would do now, with the answer that was given. It writes nothing.
   *
   * @param importId - the import, of which everything is read.
   * @returns how many people become what.
   */
  async count(importId: string): Promise<IImportedSubscribers> {
    const pass = await this.openPass(importId, null);
    return this.takeAll(pass);
  }

  /**
   * Writes the people, then takes out those who left Statuspage and are here only because an import brought them.
   *
   * @param importId - the import, of which everything is read.
   * @param held - the lease of an import that a caller holds already, who gives it up; `null` to take it here.
   * @returns how many people became what.
   * @throws {ImportQuestionOpenException} when nobody has said what becomes of those who may never have been asked.
   * @throws {ImportUnderWayException} when another import runs.
   */
  write(importId: string, held: ILease | null = null): Promise<IImportedSubscribers> {
    return this.parts.importLease.hold(held, async (beforeWrite) => {
      const planning = await this.openPass(importId, null);
      const planned = await this.takeAll(planning);
      if (planned.oldCount > 0 && planning.choice === null) {
        throw new ImportQuestionOpenException(planned.oldCount);
      }
      const { page } = planning.run;
      // Before the set-up there is nobody to bring people to.
      if (page === null) return planned;
      await beforeWrite();
      await this.note(page.id, planned);
      const pass = await this.openPass(importId, beforeWrite);
      return this.takeAll(pass);
    });
  }

  /** Writes into the change log how many come over, when anybody does. */
  private async note(pageId: string, { counts }: IImportedSubscribers): Promise<void> {
    if (countArriving(counts) === 0) return;
    const { random, store } = this.parts;
    const actor = { kind: ChangeActorKind.import, id: null };
    await store.outsideWrites.writeLogged(
      toSubscriberImportLine(random, pageId, actor, counts),
      [],
    );
  }

  /** Begins to go through the lists, to write them when there is something to call before each piece. */
  private async openPass(
    importId: string,
    beforeWrite: (() => Promise<void>) | null,
  ): Promise<IComingPass> {
    const { arrivals, choices, store } = this.parts;
    const [run, choice, parts] = await Promise.all([
      arrivals.open(beforeWrite !== null),
      choices.find(importId),
      store.reader.readAll<IPartRow>({
        // What was read comes last, so it goes before what is here.
        sql: `SELECT id AS externalId, NULL AS groupId, 0 AS isGroup, 0 AS isRead FROM component
  UNION ALL SELECT id, NULL, 1, 0 FROM componentGroup
  UNION ALL SELECT externalId, documentJson ->> 'group_id', COALESCE(documentJson ->> 'group', kind = '${ImportItemKind.componentGroup}'), 1
    FROM importItem WHERE importId = ?1 AND kind IN ('${ImportItemKind.component}', '${ImportItemKind.componentGroup}')
  ORDER BY isRead`,
        values: [importId],
      }),
    ]);
    const partsById = new Map(parts.map((part) => [part.externalId, part]));
    return { importId, beforeWrite, run, choice, parts: partsById };
  }

  /** Goes through the people who come over, then through those who left. */
  private async takeAll(pass: IComingPass): Promise<IImportedSubscribers> {
    const coming = await this.takeComing(pass);
    const { beforeWrite, importId, run } = pass;
    return { ...coming, takenOutCount: await this.leavers.keepOut(importId, run, beforeWrite) };
  }

  /** Goes through both lists, a batch after the other. */
  private async takeComing(
    pass: IComingPass,
  ): Promise<Omit<IImportedSubscribers, 'takenOutCount'>> {
    const { beforeWrite, importId, run } = pass;
    const { arrivals, staging } = this.parts;
    let [unusableCount, oldCount] = [0, 0];
    for (const kind of comingKinds) {
      let batch = await staging.list(importId, kind, '', subscribersAtOnce);
      while (batch.length > 0) {
        const { coming, unusableCount: unusableInBatch } = await this.readBatch(pass, batch);
        const people = coming.map(({ person }) => person);
        await beforeWrite?.();
        const outcomes = await arrivals.take(run, people);
        unusableCount += unusableInBatch;
        oldCount += coming.filter(({ isOld }, place) => isOld && isNews(outcomes[place])).length;
        const lastId = batch.at(-1)?.externalId ?? '';
        batch = await staging.list(importId, kind, lastId, subscribersAtOnce);
      }
    }
    return { counts: run.counts, choiceGoneCount: run.choiceGoneCount, unusableCount, oldCount };
  }

  /** @returns those of a batch who can come over. Of a channel without an address the report says so by itself. */
  private async readBatch(pass: IComingPass, batch: readonly ComingItem[]): Promise<IComingBatch> {
    const ids = batch.map(({ externalId }) => externalId);
    const goneIds = await this.leavers.findGone(pass.importId, ids);
    const found = batch
      .filter(({ externalId }) => !goneIds.has(externalId))
      .map((item) => this.readItem(item, pass));
    return {
      coming: found.filter((one) => one !== null && one !== 'unusable'),
      unusableCount: found.filter((one) => one === 'unusable').length,
    };
  }

  /** @returns somebody of the lists; `null` for one of whom Statuspage does not say where they are told. */
  private readItem(
    { document, kind }: ComingItem,
    { choice, parts }: IComingPass,
  ): IComingPerson | 'unusable' | null {
    const channel = findStatuspageChannel(document);
    if (channel === null) return null;
    const address = readStatuspageAddress(document, channel);
    const createdAt = Date.parse(document.created_at);
    if (address === null || Number.isNaN(createdAt)) return 'unusable';
    const isActiveByEmail =
      kind === ImportItemKind.activeSubscriber && channel === SubscriberChannel.email;
    const isOld = isActiveByEmail && createdAt < everybodyAskedSinceMs;
    const state = resolveState(channel, kind, isOld && choice !== OldSubscriberChoice.keep);
    const place = { address, channel, state, ...readScope(document, parts) };
    return { isOld, person: this.toPerson(document, place, isOld) };
  }

  /** @returns somebody as they are here, under their id there. Whoever is asked first starts anew, and has seven days from then. */
  private toPerson(
    { created_at, id, quarantined_at }: IStatuspageSubscriber,
    place: ComingPlace,
    isDoubtful: boolean,
  ): IArrivingSubscriber {
    const { clock, consents } = this.parts;
    const nowMs = clock.now().getTime();
    // Their clock may be ahead of ours, and nobody has agreed in the future.
    const createdAt = Math.min(Date.parse(created_at), nowMs);
    const proof = consents.createStatuspageProof(createdAt, isDoubtful);
    const isAsked = place.state === SubscriberState.unconfirmed;
    const isSetAside = place.state === SubscriberState.quarantined;
    return {
      ...{ id, ...place, isDoubtful },
      createdAt: isAsked ? nowMs : createdAt,
      confirmedAt: isAsked ? null : createdAt,
      consent: isAsked ? consents.createQuestion(nowMs, proof.source) : proof,
      quarantinedAt: isSetAside ? readTime(quarantined_at, nowMs) : null,
    };
  }
}

/**
 * @returns what somebody hears of. Of a choice only what is still there is left, and when that is nothing, it is not everything.
 * @remarks UNCONFIRMED: whoever has the whole page has no `components` (raw 18 §5), so an empty list is taken for no choice at all.
 */
function readScope(
  { components }: Pick<IStatuspageSubscriber, 'components'>,
  parts: ReadonlyMap<string, IPart>,
): Pick<ComingPlace, 'componentIds' | 'isWholePage'> {
  const isWholePage = components === undefined || components === null;
  // The reference calls it a text, which would be the id of nothing.
  const chosenIds = [components ?? []].flat();
  // A group with a component of its own beside it stands for nothing more, also when the team has moved that one here.
  const namedGroupIds = new Set(chosenIds.map((id) => parts.get(id)?.groupId));
  // Of one that was not read nobody knows the group it had, so no group counts then: less is right, and more is not.
  const isAnyUnread = chosenIds.some((id) => parts.get(id)?.isRead !== 1);
  const componentIds = chosenIds.filter((id) => {
    const part = parts.get(id);
    return part !== undefined && !namedGroupIds.has(id) && !(isAnyUnread && part.isGroup === 1);
  });
  return { componentIds, isWholePage };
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
