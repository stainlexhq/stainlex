import {
  type IImportCandidate,
  ImportedRowKind,
  type ImportMergeService,
  type IStatusReader,
  SubscriberState,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import type {
  IArrivalRun,
  IArrivingSubscriber,
  IKnownArrival,
  IMergedArrivals,
} from '../interfaces/i-arriving-subscriber.js';

/** What becomes of somebody by their address alone, and may be another thing by what an import wrote of them before. */
const comparedArrivals: ReadonlySet<SubscriberArrival> = new Set([
  ...[SubscriberArrival.added, SubscriberArrival.setAside],
  ...[SubscriberArrival.held, SubscriberArrival.known],
]);

/** A component that somebody chose. */
interface IChosenRow {
  subscriberId: string;
  componentId: string;
}

/** Somebody of whom an import noted what it wrote. */
interface INotedRow {
  externalId: string;
}

/** What somebody is subscribed to. */
interface ISubscription extends Pick<IArrivingSubscriber, 'channel' | 'isWholePage'> {
  state: SubscriberState;
  componentIds: readonly string[];
  isOwn: boolean;
}

/**
 * Lets the people of a Statuspage account go by the one rule of an import (F50, design part 3 §13): whoever is gone stays away, what
 * somebody chose here stays, and whoever has chosen nothing here gets what they chose at Statuspage.
 *
 * @remarks
 * Whoever is still to be asked is no such row: `waitingQuestion` and `askedQuestion` say all of them.
 */
export class SubscriberMergeService {
  /**
   * @param reader - reads what people chose.
   * @param merges - has the rule, and knows what the last import wrote.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly merges: Pick<ImportMergeService, 'sort'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Decides what becomes of some people.
   *
   * @param run - the pass.
   * @param arrivals - the people, with what is known of their addresses.
   * @param outcomes - what becomes of each by that alone.
   * @returns what becomes of each, and what notes it.
   */
  async merge(
    { groupIds }: Pick<IArrivalRun, 'groupIds'>,
    arrivals: readonly IKnownArrival[],
    outcomes: readonly SubscriberArrival[],
  ): Promise<IMergedArrivals> {
    const compared = arrivals.filter((arrival, place) =>
      isCompared(arrival, outcomes[place] ?? SubscriberArrival.repeated),
    );
    const [chosen, notedIds] = await Promise.all([
      this.readChosen(compared),
      this.findNoted(compared),
    ]);
    const candidates = compared.map((arrival) =>
      toCandidate(arrival, toComparedId(arrival, notedIds), chosen, groupIds),
    );
    const { dueIds, keptIds, notes } = await this.merges.sort(
      { reader: this.reader, atMs: this.clock.now().getTime() },
      ImportedRowKind.subscriber,
      candidates,
    );
    const absentIds = new Set(
      candidates.filter(({ present }) => present === null).map(({ id }) => id),
    );
    const kept = new Set(keptIds);
    return {
      notes,
      outcomes: outcomes.map((outcome, place) => {
        const arrival = arrivals[place];
        const id = arrival === undefined ? '' : toComparedId(arrival, notedIds);
        if (dueIds.has(id)) {
          return outcome === SubscriberArrival.known ? SubscriberArrival.refreshed : outcome;
        }
        return absentIds.has(id) && !kept.has(id) ? SubscriberArrival.left : outcome;
      }),
    };
  }

  /** @returns the ids of those who are here and came back there under another id, when an import noted what it wrote of them. */
  private async findNoted(arrivals: readonly IKnownArrival[]): Promise<ReadonlySet<string>> {
    const ids = arrivals.flatMap(({ known, person }) =>
      known.id === null || known.id === person.id ? [] : [known.id],
    );
    if (ids.length === 0) return new Set();
    const rows = await this.reader.readAll<INotedRow>({
      sql: `SELECT externalId FROM importedRow
  WHERE kind = '${ImportedRowKind.subscriber}' AND externalId IN (SELECT value FROM json_each(?1))`,
      values: [JSON.stringify(ids)],
    });
    return new Set(rows.map(({ externalId }) => externalId));
  }

  /** @returns the components that those of the people chose who are here. */
  private async readChosen(
    arrivals: readonly IKnownArrival[],
  ): Promise<ReadonlyMap<string, readonly string[]>> {
    const ids = arrivals.flatMap(({ known }) => known.id ?? []);
    if (ids.length === 0) return new Map();
    const rows = await this.reader.readAll<IChosenRow>({
      sql: `SELECT subscriberId, componentId FROM subscriberComponent
  WHERE subscriberId IN (SELECT value FROM json_each(?1))`,
      values: [JSON.stringify(ids)],
    });
    const byId = Map.groupBy(rows, ({ subscriberId }) => subscriberId);
    return new Map(
      [...byId].map(([id, chosen]) => [id, chosen.map(({ componentId }) => componentId)]),
    );
  }
}

/** @returns whether the rule has a say. Who is still to be asked, or was asked here and has said nothing, goes by the questions. */
function isCompared({ known, person }: IKnownArrival, outcome: SubscriberArrival): boolean {
  const { unconfirmed } = SubscriberState;
  const isSilent = outcome === SubscriberArrival.known && known.state === unconfirmed;
  return person.state !== unconfirmed && !isSilent && comparedArrivals.has(outcome);
}

/**
 * @returns under which id somebody is compared with what an import wrote. Whoever left there and came back has a new id there, and is
 *   here under the old one.
 */
function toComparedId({ known, person }: IKnownArrival, notedIds: ReadonlySet<string>): string {
  const { id, importSource, state } = known;
  if (id === null || state === SubscriberState.unconfirmed) return person.id;
  // What another service wrote of them is no word of this one.
  if ((person.consent.importSource ?? null) !== importSource) return person.id;
  return notedIds.has(id) ? id : person.id;
}

/** @returns somebody for the rule. Whoever has not confirmed here is as good as not here: a proof from there confirms them. */
function toCandidate(
  { known, person }: IKnownArrival,
  id: string,
  chosen: ReadonlyMap<string, readonly string[]>,
  groupIds: IArrivalRun['groupIds'],
): IImportCandidate {
  const { channel, isWholePage, state } = person;
  const componentIds = resolveChosen(person.componentIds, groupIds);
  return {
    id,
    incoming: toContent({ channel, isWholePage, state, componentIds, isOwn: false }),
    present:
      known.id === null || known.state === null || known.state === SubscriberState.unconfirmed
        ? null
        : toContent({
            ...{ channel, state: known.state, isWholePage: known.isWholePage === 1 },
            ...{ componentIds: chosen.get(known.id) ?? [], isOwn: known.isOwn === 1 },
          }),
  };
}

/** @returns the components that a choice stands for, as the statement that writes it finds them. */
function resolveChosen(
  chosenIds: readonly string[],
  groupIds: IArrivalRun['groupIds'],
): readonly string[] {
  if (chosenIds.length === 0) return [];
  const chosen = new Set(chosenIds);
  const named = [...groupIds.keys()].filter((id) => chosen.has(id));
  const groupsOfNamed = new Set(named.map((id) => groupIds.get(id) ?? ''));
  const members = [...groupIds].flatMap(([id, groupId]) =>
    groupId !== null && chosen.has(groupId) && !groupsOfNamed.has(groupId) ? [id] : [],
  );
  return [...named, ...members];
}

/** @returns what somebody is subscribed to as one text, without their address. */
function toContent({ channel, componentIds, isOwn, isWholePage, state }: ISubscription): string {
  return JSON.stringify([channel, state, isWholePage, componentIds.toSorted(), isOwn]);
}
