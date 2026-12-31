import { ChangeActorKind, type ILease, SubscriberChannel, SubscriberState } from '@stainlex/status';

import { importRules, subscribersAtOnce } from '../constants/import-rules.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportSource } from '../enums/import-source.enum.js';
import { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import { ImportQuestionOpenException } from '../exceptions/import-question-open.exception.js';
import type { IArrivalRun, IArrivingSubscriber } from '../interfaces/i-arriving-subscriber.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type {
  IImportedSubscribers,
  IImportSubscriberParts,
} from '../interfaces/i-imported-subscribers.js';
import type { IPersonIdentity } from '../interfaces/i-person-identity.js';
import type { StagedSubscriber } from '../interfaces/i-staged-documents.js';
import type { ImportLeaverService } from './import-leaver.service.js';
import type { InstatusIdentityService } from './instatus-identity.service.js';
import type { ImportMissingService } from './import-missing.service.js';
import { readImportSource } from './import-source.function.js';
import { findStatuspageChannel, readStatuspageAddress } from './statuspage-person.function.js';
import { countArriving, toSubscriberImportLine } from './subscriber-import-line.function.js';

/** From when on Statuspage asked everybody. */
const everybodyAskedSinceMs = Date.parse(importRules.everybodyAskedSince);

/** A list of people who come over. */
type ComingKind =
  | ImportItemKind.activeSubscriber
  | ImportItemKind.quarantinedSubscriber
  | ImportItemKind.recountedSubscriber;

/** The lists of people who come over. Whoever moved from one to the other while they were read is in both, and stays set aside. */
const comingKinds: readonly ComingKind[] = [
  ImportItemKind.quarantinedSubscriber,
  ImportItemKind.activeSubscriber,
];

/** The same when a list was read twice: whoever is not in the second reading any more has left meanwhile. */
const recountedKinds: readonly ComingKind[] = [ImportItemKind.recountedSubscriber];

/** Somebody who comes over, and whether the question of the preview is about them. */
interface IComingPerson {
  person: IArrivingSubscriber;
  isOld: boolean;
}

/** Where somebody is told, and of what. */
type ComingPlace = Pick<
  IArrivingSubscriber,
  'address' | 'channel' | 'componentIds' | 'id' | 'isWholePage' | 'state'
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
  parts: ReadonlyMap<string, IPartPlace>;
  /** The service, and the page there. */
  source: ImportSource;
  sourcePageId: string;
  /** The lists to go through. */
  kinds: readonly ComingKind[];
}

/** Where a component or a group stands at its service. */
interface IPartPlace {
  isGroup: boolean;
  /** The group it has there; `null` without one, and for what is only here. */
  groupId: string | null;
}

/** The same as the database has it. */
interface IPartRow extends Pick<IImportItem, 'externalId'>, Pick<IPartPlace, 'groupId'> {
  isGroup: 0 | 1;
}

/** A row of the lists. */
type ComingItem = IImportItem<ComingKind>;

/** What a batch of rows gives. */
interface IComingBatch {
  coming: readonly IComingPerson[];
  /** How many have an address that nothing can be sent to. */
  unusableCount: number;
}

/**
 * Brings the subscribers of an account over, from the staging table (F50, design part 3 §13, D259).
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
   * @param missing - does so for a service that does not say who has left.
   * @param identities - knows who somebody of Instatus is here.
   */
  constructor(
    private readonly parts: IImportSubscriberParts,
    private readonly leavers: ImportLeaverService,
    private readonly missing: Pick<ImportMissingService, 'takeOut'>,
    private readonly identities: InstatusIdentityService,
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
    const { arrivals, choices, staging, store } = this.parts;
    const [run, choice, parts, [start], recounted] = await Promise.all([
      arrivals.open(beforeWrite !== null),
      choices.find(importId),
      store.reader.readAll<IPartRow>({
        sql: `SELECT externalId, kind = '${ImportItemKind.componentGroup}' AS isGroup, documentJson ->> 'group_id' AS groupId
    FROM importItem WHERE importId = ?1 AND kind IN ('${ImportItemKind.component}', '${ImportItemKind.componentGroup}')
  UNION ALL SELECT id, 0, NULL FROM component UNION ALL SELECT id, 1, NULL FROM componentGroup`,
        values: [importId],
      }),
      staging.list(importId, ImportItemKind.import, '', 1),
      staging.find(importId, ImportItemKind.list, ImportItemKind.recountedSubscriber),
    ]);
    return {
      ...{ importId, beforeWrite, run, choice },
      parts: indexParts(parts),
      source: readImportSource(start?.document ?? {}),
      sourcePageId: start?.externalId ?? '',
      kinds: recounted?.state === ImportItemState.read ? recountedKinds : comingKinds,
    };
  }

  /**
   * Goes through the people who come over, then through those who left. Whoever is only missing comes before all of them: only an
   * earlier import can have brought them, so the preview and the import count the same.
   */
  private async takeAll(pass: IComingPass): Promise<IImportedSubscribers> {
    const { beforeWrite, importId, run } = pass;
    const { doubt, takenOutCount } = await this.missing.takeOut(importId, beforeWrite);
    const coming = await this.takeComing(pass);
    const leftCount = await this.leavers.keepOut(importId, run, beforeWrite);
    return { ...coming, takenOutCount: leftCount + takenOutCount, doubt };
  }

  /** Goes through both lists, a batch after the other. */
  private async takeComing(
    pass: IComingPass,
  ): Promise<Omit<IImportedSubscribers, 'doubt' | 'takenOutCount'>> {
    const { beforeWrite, importId, kinds, run } = pass;
    const { arrivals, staging } = this.parts;
    let [unusableCount, oldCount] = [0, 0];
    for (const kind of kinds) {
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
    const [goneIds, identities] = await Promise.all([
      this.leavers.findGone(pass.importId, ids),
      this.findIdentities(pass, batch),
    ]);
    const found = batch
      .filter(({ externalId }) => !goneIds.has(externalId))
      .map((item) => this.readItem(item, pass, identities.get(item.externalId)));
    return {
      coming: found.filter((one) => one !== null && one !== 'unusable'),
      unusableCount: found.filter((one) => one === 'unusable').length,
    };
  }

  /**
   * Finds out who the people of a batch are here. Whom an earlier import from Instatus brought as active are not in the question again,
   * and without its answer they are neither asked, nor cut off from what they chose there since.
   */
  private async findIdentities(
    { run: { page }, source }: IComingPass,
    batch: readonly ComingItem[],
  ): Promise<ReadonlyMap<string, IPersonIdentity>> {
    // Before the set-up nobody is here, and people are only counted.
    if (source !== ImportSource.instatus || page === null) return new Map();
    return this.identities.resolve(
      page,
      batch.map(({ document }) => document),
    );
  }

  /** @returns somebody of the lists; `null` for one of whom the service does not say where they are told. */
  private readItem(
    { document, kind }: ComingItem,
    pass: IComingPass,
    identity: IPersonIdentity = { id: document.id, isKeptBefore: false },
  ): IComingPerson | 'unusable' | null {
    const channel = findStatuspageChannel(document);
    if (channel === null) return null;
    const address = readStatuspageAddress(document, channel);
    const createdAt = Date.parse(document.created_at);
    if (address === null || Number.isNaN(createdAt)) return 'unusable';
    const isOld =
      kind !== ImportItemKind.quarantinedSubscriber &&
      channel === SubscriberChannel.email &&
      mayBeUnasked(pass.source, createdAt);
    const state = resolveState(channel, kind, isOld && !isKept(identity, pass));
    const place = { id: identity.id, address, channel, state, ...readScope(document, pass) };
    return { isOld, person: this.toPerson(document, place, isOld, pass) };
  }

  /** @returns somebody as they are here. Whoever is asked first starts anew, and has seven days from then. */
  private toPerson(
    { created_at, quarantined_at }: StagedSubscriber,
    place: ComingPlace,
    isDoubtful: boolean,
    { source, sourcePageId }: IComingPass,
  ): IArrivingSubscriber {
    const { clock, consents } = this.parts;
    const nowMs = clock.now().getTime();
    // Their clock may be ahead of ours, and nobody has agreed in the future.
    const createdAt = Math.min(Date.parse(created_at), nowMs);
    const proof =
      source === ImportSource.instatus
        ? consents.createInstatusProof(createdAt, isDoubtful, sourcePageId)
        : consents.createStatuspageProof(createdAt, isDoubtful);
    const isAsked = place.state === SubscriberState.unconfirmed;
    const isSetAside = place.state === SubscriberState.quarantined;
    return {
      ...{ ...place, isDoubtful },
      createdAt: isAsked ? nowMs : createdAt,
      confirmedAt: isAsked ? null : createdAt,
      // The question takes the place of the words, and leaves which import it was.
      consent: isAsked ? { ...proof, ...consents.createQuestion(nowMs, proof.source) } : proof,
      quarantinedAt: isSetAside ? readTime(quarantined_at, nowMs) : null,
    };
  }
}

/**
 * @returns what somebody hears of. Of a choice only what is still there is left, and when that is nothing, it is not everything.
 * @remarks UNCONFIRMED: whoever has the whole page has no `components` (raw 18 §5), so an empty list is taken for no choice at all.
 */
function readScope(
  { components }: Pick<StagedSubscriber, 'components'>,
  { parts, source }: Pick<IComingPass, 'parts' | 'source'>,
): Pick<ComingPlace, 'componentIds' | 'isWholePage'> {
  const isWholePage = components === undefined || components === null;
  // The reference calls it a text, which would be the id of nothing.
  const chosenIds = [components ?? []].flat();
  const presentIds = chosenIds.filter((id) => parts.has(id));
  // A group with a component of its own beside it stands for nothing more, also when the team has moved that one here.
  const namedGroupIds = new Set(presentIds.map((id) => parts.get(id)?.groupId));
  // The one that is gone may have been such a component.
  const isGroupUnclear = source === ImportSource.instatus && presentIds.length < chosenIds.length;
  const componentIds = presentIds
    .filter((id) => !namedGroupIds.has(id))
    .filter((id) => !isGroupUnclear || parts.get(id)?.isGroup === false);
  return { componentIds, isWholePage };
}

/** @returns whether the team keeps somebody who may have been added without being asked: by its answer, or since an import before. */
function isKept(
  { isKeptBefore }: IPersonIdentity,
  { choice }: Pick<IComingPass, 'choice'>,
): boolean {
  return isKeptBefore || choice === OldSubscriberChoice.keep;
}

/** @returns the parts by their ids. What a part is at its service goes before what it is here. */
function indexParts(rows: readonly IPartRow[]): ReadonlyMap<string, IPartPlace> {
  const parts = new Map<string, IPartPlace>();
  for (const { externalId, groupId, isGroup } of rows) {
    const known = parts.get(externalId);
    parts.set(externalId, {
      groupId: groupId ?? known?.groupId ?? null,
      isGroup: isGroup === 1 || known?.isGroup === true,
    });
  }
  return parts;
}

/** @returns whether somebody may have been added without being asked: at Instatus anybody, since it says so of nobody. */
function mayBeUnasked(source: ImportSource, createdAt: number): boolean {
  return source === ImportSource.instatus || createdAt < everybodyAskedSinceMs;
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
