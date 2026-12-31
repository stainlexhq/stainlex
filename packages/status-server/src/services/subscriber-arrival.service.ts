import {
  hashSubscriberAddress,
  type IStatusStatement,
  type IStatusStore,
  SubscriberChannel,
  SubscriberState,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import { SubscriberArrival } from '../enums/subscriber-arrival.enum.js';
import type {
  IArrivingSubscriber,
  IArrivalPage,
  IArrivalRun,
} from '../interfaces/i-arriving-subscriber.js';
import type { ISecretSource } from '../ports/secret-source.port.js';
import { toSeenHash } from './seen-hash.function.js';

/** What the database knows of an address. */
interface IKnownArrivalRow {
  /** The subscriber who has it; `null` for nobody. */
  id: string | null;
  state: SubscriberState | null;
  isLeft: 0 | 1;
}

/** Somebody whom an earlier import had asked. */
interface IAskedRow {
  writtenHash: string;
}

/** Somebody of a list, with what is known of them. */
interface IKnownArrival {
  person: IArrivingSubscriber;
  addressHash: string;
  known: IKnownArrivalRow;
}

/** What becomes of somebody who is written. */
const writtenArrivals: ReadonlySet<SubscriberArrival> = new Set([
  ...[SubscriberArrival.added, SubscriberArrival.setAside],
  ...[SubscriberArrival.held, SubscriberArrival.asked],
]);

/** What becomes of somebody of whom it is told that their choice is gone. */
const choiceGoneArrivals: ReadonlySet<SubscriberArrival> = new Set([
  ...writtenArrivals,
  SubscriberArrival.nothingToAsk,
]);

/** @returns whether somebody chose components, and none of them is left on the page. */
function hasNothingChosen(
  archivedIds: IArrivalRun['archivedIds'],
  person: Pick<IArrivingSubscriber, 'componentIds' | 'isWholePage'> | undefined,
): boolean {
  return person?.isWholePage === false && person.componentIds.every((id) => archivedIds.has(id));
}

/** SQL for whether the address with the hash `?2` has not left. It stands in the very statement that writes the person. */
const hasNotLeftSql = 'NOT EXISTS (SELECT 1 FROM suppression WHERE addressHash = ?2)';

/** The components that somebody chose. A group stands for its components, when none of them is named beside it. */
const chosenComponentsSql = `component.id IN (SELECT value FROM json_each(?2))
    OR (component.groupId IN (SELECT value FROM json_each(?2)) AND NOT EXISTS (SELECT 1 FROM component AS named
      WHERE named.groupId = component.groupId AND named.id IN (SELECT value FROM json_each(?2))))`;

/** Before the set-up there is no key, and nothing to compare with: the hashes only tell a repeated address. */
const keyBeforeSetUp = 'none';

/**
 * Brings the people of any list over, a batch at a time (F50, design part 3 §13).
 *
 * @remarks
 * - **Whoever left here, or was deleted, never comes back:** the statement that writes a person looks for the hash itself, so not
 *   even somebody who leaves at that moment does.
 * - **It only adds.** Whoever is here stays as they are; only somebody who has not confirmed here, and did elsewhere, is confirmed
 *   by it. So the same list twice changes nothing.
 * - **It sends nothing.** Whoever must be asked first is noted, and `ImportQuestionPartService` asks them.
 */
export class SubscriberArrivalService {
  /**
   * @param store - holds the subscribers.
   * @param clock - the only source of now.
   * @param secretSource - makes the tokens of their links.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly clock: IClock,
    private readonly secretSource: ISecretSource,
  ) {}

  /**
   * Begins a pass over a list.
   *
   * @param isWritten - whether people are written, or only counted.
   * @returns the pass, for each {@link take}.
   */
  async open(isWritten: boolean): Promise<IArrivalRun> {
    const [page = null] = await this.store.reader.readAll<IArrivalPage>({
      sql: 'SELECT id, suppressionKey FROM page ORDER BY id LIMIT 1',
      values: [],
    });
    const asked = await this.store.reader.readAll<IAskedRow>({
      sql: `SELECT writtenHash FROM importedRow WHERE kind = '${ImportedRowKind.askedQuestion}'`,
      values: [],
    });
    const archived = await this.store.reader.readAll<Pick<IArrivalPage, 'id'>>({
      sql: `SELECT id FROM component WHERE archivedAt IS NOT NULL
  UNION SELECT groupId FROM component WHERE groupId IS NOT NULL GROUP BY groupId HAVING COUNT(archivedAt) = COUNT(*)`,
      values: [],
    });
    const { added, setAside, held, known, left, askedBefore, nothingToAsk, repeated } =
      SubscriberArrival;
    const counts = {
      ...{ [added]: 0, [setAside]: 0, [held]: 0, [SubscriberArrival.asked]: 0 },
      ...{ [known]: 0, [left]: 0, [askedBefore]: 0, [repeated]: 0 },
      [nothingToAsk]: 0,
    };
    return {
      ...{ page, isWritten: isWritten && page !== null, seenHashes: new Set<string>() },
      ...{ counts, choiceGoneCount: 0, archivedIds: new Set(archived.map(({ id }) => id)) },
      askedHashes: new Set(asked.map(({ writtenHash }) => writtenHash)),
    };
  }

  /**
   * Takes some people of the list, all in one transaction.
   *
   * @param run - the pass.
   * @param people - a hundred or so, with addresses in the spelling the database has.
   * @returns what becomes of each, in their order.
   */
  async take(
    run: IArrivalRun,
    people: readonly IArrivingSubscriber[],
  ): Promise<SubscriberArrival[]> {
    const arrivals = await this.look(run, people);
    const planned = arrivals.map((arrival) => resolveArrival(run, arrival));
    const outcomes = run.isWritten ? await this.write(run, arrivals, planned) : planned;
    outcomes.forEach((outcome, place) => {
      run.counts[outcome] += 1;
      if (choiceGoneArrivals.has(outcome) && hasNothingChosen(run.archivedIds, people[place])) {
        run.choiceGoneCount += 1;
      }
    });
    return outcomes;
  }

  /** @returns the people with what the database knows of their addresses. */
  private async look(
    { page }: IArrivalRun,
    people: readonly IArrivingSubscriber[],
  ): Promise<IKnownArrival[]> {
    const key = page?.suppressionKey ?? keyBeforeSetUp;
    const hashes = await Promise.all(
      people.map(({ address }) => hashSubscriberAddress(key, address)),
    );
    const asked = people.map(({ channel }, place) => ({ channel, addressHash: hashes[place] }));
    const rows = await this.store.reader.readAll<IKnownArrivalRow>({
      sql: `SELECT subscriber.id, subscriber.state,
    EXISTS (SELECT 1 FROM suppression WHERE addressHash = wanted.value ->> 'addressHash') AS isLeft
  FROM json_each(?2) AS wanted LEFT JOIN subscriber ON subscriber.pageId = ?1
    AND subscriber.channel = wanted.value ->> 'channel' AND subscriber.addressHash = wanted.value ->> 'addressHash'
  ORDER BY wanted.key`,
      values: [page?.id ?? '', JSON.stringify(asked)],
    });
    return people.map((person, place) => {
      const [addressHash, known] = [hashes[place], rows[place]];
      if (addressHash === undefined || known === undefined) {
        throw new RangeError('The database gave fewer rows than it was asked for.');
      }
      return { person, addressHash, known };
    });
  }

  /** Writes those who come over. @returns what became of each: somebody may have signed up or left since they were looked up. */
  private async write(
    { page }: IArrivalRun,
    arrivals: readonly IKnownArrival[],
    planned: readonly SubscriberArrival[],
  ): Promise<SubscriberArrival[]> {
    const statements: IStatusStatement[] = [];
    const places = new Map<number, number>();
    arrivals.forEach((arrival, place) => {
      if (!writtenArrivals.has(planned[place] ?? SubscriberArrival.known)) return;
      places.set(place, statements.length);
      statements.push(...this.toStatements(page?.id ?? '', arrival));
    });
    const changed = statements.length === 0 ? [] : await this.store.outsideWrites.write(statements);
    return planned.map((outcome, place) => {
      const statementPlace = places.get(place);
      const isLost = statementPlace !== undefined && changed[statementPlace] === 0;
      return isLost ? SubscriberArrival.known : outcome;
    });
  }

  /** @returns the statements for one person; the first one's count says whether they came over. */
  private toStatements(
    pageId: string,
    { addressHash, known, person }: IKnownArrival,
  ): IStatusStatement[] {
    const linkToken = this.secretSource.createSecret();
    const consentJson = JSON.stringify(person.consent);
    return known.id === null
      ? [
          toInsertion(person, { pageId, addressHash, linkToken, consentJson }),
          // The token tells that this very row was written, and no other had the id.
          ...toChoiceInsertion(person, 'subscriber.id = ?1 AND linkToken = ?3', [
            person.id,
            linkToken,
          ]),
          ...(person.state === SubscriberState.unconfirmed
            ? [this.toQuestion(person.id, addressHash, linkToken)]
            : []),
        ]
      : [
          toConfirmation(known.id, addressHash, person, consentJson),
          {
            sql: `DELETE FROM subscriberComponent WHERE subscriberId IN (SELECT id FROM subscriber WHERE id = ?1 AND consentJson = ?2)`,
            values: [known.id, consentJson],
          },
          ...toChoiceInsertion(person, 'subscriber.id = ?1 AND consentJson = ?3', [
            known.id,
            consentJson,
          ]),
        ];
  }

  private toQuestion(id: string, addressHash: string, linkToken: string): IStatusStatement {
    return {
      sql: `INSERT INTO importedRow (kind, externalId, writtenHash, at)
  SELECT '${ImportedRowKind.waitingQuestion}', id, ?2, ?4 FROM subscriber WHERE id = ?1 AND linkToken = ?3
  ON CONFLICT DO NOTHING`,
      values: [id, addressHash, linkToken, this.clock.now().getTime()],
    };
  }
}

/** Decides what becomes of somebody. */
function resolveArrival(
  { archivedIds, askedHashes, seenHashes }: IArrivalRun,
  { addressHash, known, person }: IKnownArrival,
): SubscriberArrival {
  const seenKey = toSeenHash(person.channel, addressHash);
  if (seenHashes.has(seenKey)) return SubscriberArrival.repeated;
  seenHashes.add(seenKey);
  if (known.isLeft === 1) return SubscriberArrival.left;
  const isUnproved = person.state === SubscriberState.unconfirmed;
  const isSilent = askedHashes.has(addressHash) && (isUnproved || person.isDoubtful);
  const canBeWritten = !isSilent && isOpenFor(known, isUnproved);
  if (canBeWritten) return resolveWritten(archivedIds, person);
  return known.id === null ? SubscriberArrival.askedBefore : SubscriberArrival.known;
}

/** @returns whether nobody has the address, or somebody who has not confirmed here and did elsewhere. */
function isOpenFor({ id, state }: IKnownArrivalRow, isUnproved: boolean): boolean {
  return id === null || (state === SubscriberState.unconfirmed && !isUnproved);
}

/** @returns what somebody is here who comes over. */
function resolveWritten(
  archivedIds: IArrivalRun['archivedIds'],
  person: IArrivingSubscriber,
): SubscriberArrival {
  const { channel, state } = person;
  if (state === SubscriberState.unconfirmed) {
    return hasNothingChosen(archivedIds, person)
      ? SubscriberArrival.nothingToAsk
      : SubscriberArrival.asked;
  }
  if (channel !== SubscriberChannel.email) return SubscriberArrival.held;
  return state === SubscriberState.quarantined
    ? SubscriberArrival.setAside
    : SubscriberArrival.added;
}

/** What a new row has beside the person. */
interface INewRowParts {
  pageId: string;
  addressHash: string;
  linkToken: string;
  consentJson: string;
}

/** @returns the statement that adds somebody, unless they have left, or are here by now. */
function toInsertion(
  person: IArrivingSubscriber,
  { addressHash, consentJson, linkToken, pageId }: INewRowParts,
): IStatusStatement {
  const { address, channel, confirmedAt, createdAt, id, isWholePage, quarantinedAt, state } =
    person;
  return {
    sql: `INSERT INTO subscriber (id, addressHash, pageId, channel, address, state, isWholePage, linkToken, createdAt,
    confirmedAt, consentJson, quarantinedAt)
  SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12 WHERE ${hasNotLeftSql} ON CONFLICT DO NOTHING`,
    values: [
      ...[id, addressHash, pageId, channel, address, state, isWholePage ? 1 : 0, linkToken],
      ...[createdAt, confirmedAt, consentJson, quarantinedAt],
    ],
  };
}

/** @returns the statement that confirms somebody who has not done so here, by what they agreed to elsewhere. */
function toConfirmation(
  id: string,
  addressHash: string,
  { confirmedAt, createdAt, isWholePage, quarantinedAt, state }: IArrivingSubscriber,
  consentJson: string,
): IStatusStatement {
  return {
    sql: `UPDATE subscriber SET state = ?3, isWholePage = ?4, createdAt = ?5, confirmedAt = ?6, consentJson = ?7, quarantinedAt = ?8
  WHERE id = ?1 AND state = '${SubscriberState.unconfirmed}' AND ${hasNotLeftSql}`,
    values: [
      ...[id, addressHash, state, isWholePage ? 1 : 0, createdAt, confirmedAt, consentJson],
      quarantinedAt,
    ],
  };
}

/**
 * @returns the statement that keeps what somebody chose, for the row that a condition finds by the values `?1` and `?3`; none for
 *   the whole page.
 */
function toChoiceInsertion(
  { componentIds }: IArrivingSubscriber,
  rowSql: string,
  [id, mark]: readonly [string, string],
): IStatusStatement[] {
  if (componentIds.length === 0) return [];
  const statement = {
    sql: `INSERT INTO subscriberComponent (subscriberId, componentId)
  SELECT subscriber.id, component.id FROM subscriber, component WHERE ${rowSql} AND (${chosenComponentsSql})
  ON CONFLICT DO NOTHING`,
    values: [id, JSON.stringify(componentIds), mark],
  };
  return [statement];
}
