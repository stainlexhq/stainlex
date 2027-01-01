import { hashSubscriberAddress, type IStatusStore, type ISubscriber } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { subscribersAtOnce } from '../constants/import-rules.constant.js';
import { instatusApi } from '../constants/instatus-api.constant.js';
import { instatusPeople } from '../constants/instatus-people.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { MissingDoubt } from '../enums/missing-doubt.enum.js';
import type { IArrivalPage } from '../interfaces/i-arriving-subscriber.js';
import type { ILeaver, IMissingDoubt, IMissingOutcome } from '../interfaces/i-missing-people.js';
import type { StagedSubscriber } from '../interfaces/i-staged-documents.js';
import { readImportSource } from './import-source.function.js';
import type { ImportStagingService } from './import-staging.service.js';
import { toInstatusPersonId } from './instatus-person.function.js';
import { toLeaverStatements } from './leaver-statements.function.js';
import { pause } from './pause.function.js';
import { toSeenHash } from './seen-hash.function.js';
import { findStatuspageChannel, readStatuspageAddress } from './statuspage-person.function.js';

const { activeSubscriber, list: listKind, recountedSubscriber } = ImportItemKind;

/** SQL for whether an import from Instatus brought somebody, who has neither confirmed nor chosen here since. */
const isBroughtSql = `COALESCE(consentJson ->> 'importSource', '') = '${instatusApi.source}'
    AND COALESCE(consentJson ->> 'isOwn', 0) = 0`;

/** The subscriber on the page `?1`, by the channel `?2` and the hash `?3`, whom an import of the page `?4` there brought. */
const broughtPersonSql = `SELECT id FROM subscriber WHERE pageId = ?1 AND channel = ?2 AND addressHash = ?3
    AND consentJson ->> 'importPageId' = ?4 AND ${isBroughtSql}`;

/** Somebody who is here. */
interface ILookedAtRow extends ILeaver, Pick<ISubscriber, 'id'> {
  /** The page there that an import brought them from. */
  importPageId: string | null;
  isBrought: 0 | 1;
}

/** Those whom imports from Instatus brought. */
interface IBroughtPeople {
  /** From the page that is imported now. */
  people: readonly ILookedAtRow[];
  /** How many came from another one. */
  otherPageCount: number;
}

/** Who is missing. */
interface IMissingPeople {
  page: IArrivalPage | null;
  sourcePageId: string;
  /** Whose address is in neither reading of the list. */
  people: readonly ILookedAtRow[];
  broughtCount: number;
  otherPageCount: number;
  readings: IReadingDifference;
}

/** Who is in the list. */
interface IPresentPeople {
  /** The hashes of the addresses in either reading, each with its channel. */
  hashes: ReadonlySet<string>;
  readings: IReadingDifference;
}

/** What two readings of the list have not in common. */
interface IReadingDifference {
  /** Whether somebody of the first one is not in the second. */
  isAnyLost: boolean;
  /** How many people of the second one are not in the first: they signed up meanwhile. */
  strangerCount: number;
}

const noDifference: IReadingDifference = { isAnyLost: false, strangerCount: 0 };

const nobody: IMissingOutcome = { takenOutCount: 0, doubt: null };

/**
 * Takes out who has left a service that says nowhere who that is: Instatus (F50, the import from Instatus §5.2, IN-3). There they are
 * only missing in the list.
 *
 * @remarks
 * What it does cannot be undone, so **any doubt takes nobody out, and is told**: a list that was refused, empty, not read to its end,
 * or read once only; an order that changed while it was read; a page that is another one; and more missing people than can be believed.
 * Whoever confirmed or chose here, came by a file or from Statuspage is never looked for.
 */
export class ImportMissingService {
  /**
   * @param store - holds the subscribers.
   * @param staging - has the list.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'outsideWrites'>,
    private readonly staging: Pick<ImportStagingService, 'find' | 'list' | 'readBatches'>,
    private readonly clock: IClock,
  ) {}

  /**
   * Says whether anybody is missing in what is read by now. Then the list has to be read once more: when somebody leaves meanwhile,
   * the next page of it leaves out a person.
   *
   * @param importId - the import.
   * @returns whether anybody is.
   */
  async isAnybodyMissing(importId: string): Promise<boolean> {
    return (await this.findMissing(importId)).people.length > 0;
  }

  /**
   * Takes out who is missing, unless there is any doubt.
   *
   * @param importId - the import.
   * @param beforeWrite - is called before each piece, and throws when the import may not go on; `null` to only count.
   * @returns how many are taken out, or would be, and why nobody is.
   */
  async takeOut(
    importId: string,
    beforeWrite: (() => Promise<void>) | null,
  ): Promise<IMissingOutcome> {
    const missing = await this.findMissing(importId);
    const { broughtCount, otherPageCount, page, people, sourcePageId } = missing;
    if (broughtCount + otherPageCount === 0) return nobody;
    const doubt = await this.findDoubt(importId, missing);
    if (doubt !== null) return { takenOutCount: 0, doubt };
    if (beforeWrite === null || page === null) return { ...nobody, takenOutCount: people.length };
    for (let start = 0; start < people.length; start += subscribersAtOnce) {
      await beforeWrite();
      const batch = people.slice(start, start + subscribersAtOnce);
      await this.write(page.id, sourcePageId, batch);
      await letOthersWork();
    }
    return { ...nobody, takenOutCount: people.length };
  }

  private async write(
    pageId: string,
    sourcePageId: string,
    people: readonly ILeaver[],
  ): Promise<void> {
    const atMs = this.clock.now().getTime();
    await this.store.outsideWrites.write(
      people.flatMap((person) => {
        const values = [pageId, person.channel, person.addressHash, sourcePageId];
        return toLeaverStatements(pageId, person, { sql: broughtPersonSql, values }, atMs);
      }),
    );
  }

  /** @returns why nobody may be taken out; `null` when nothing speaks against it. */
  private async findDoubt(
    importId: string,
    { broughtCount, people, readings }: IMissingPeople,
  ): Promise<IMissingDoubt | null> {
    const missingCount = people.length;
    const reason =
      broughtCount === 0
        ? MissingDoubt.otherPage
        : ((await this.findReadingDoubt(importId, missingCount > 0)) ??
          findCountDoubt(broughtCount, missingCount) ??
          (missingCount === 0 ? null : await this.findOrderDoubt(importId, readings)));
    return reason === null ? null : { reason, broughtCount, missingCount };
  }

  /** @returns what is wrong with the readings; `null` for nothing. Once is enough when nobody is missing. */
  private async findReadingDoubt(
    importId: string,
    isAnyMissing: boolean,
  ): Promise<MissingDoubt | null> {
    const first = await this.findListDoubt(importId, activeSubscriber);
    if (!isAnyMissing) return first;
    return first ?? (await this.findListDoubt(importId, recountedSubscriber));
  }

  /**
   * Looks whether somebody may be in none of the pages because the order changed. Whoever signs up while the list is read pushes the
   * others on by one: one of them is in it again, and nobody is left out. Such a one is a stranger in the second reading, so more
   * repeated rows than strangers come from something else.
   */
  private async findOrderDoubt(
    importId: string,
    { isAnyLost, strangerCount }: IReadingDifference,
  ): Promise<MissingDoubt | null> {
    const progress = await this.staging.find(importId, listKind, activeSubscriber);
    const repeatedCount = progress?.document.repeatedCount ?? 0;
    return isAnyLost || repeatedCount > strangerCount ? MissingDoubt.unsteady : null;
  }

  /** @returns what is wrong with one reading of the list; `null` for nothing. */
  private async findListDoubt(
    importId: string,
    kind: ImportItemKind,
  ): Promise<MissingDoubt | null> {
    const [progress, rows] = await Promise.all([
      this.staging.find(importId, listKind, kind),
      this.staging.list(importId, kind, '', 1),
    ]);
    if (progress?.document.isRefused === true) return MissingDoubt.refused;
    if (progress?.state !== ImportItemState.read) return MissingDoubt.unfinished;
    return rows.length === 0 ? MissingDoubt.empty : null;
  }

  /** Compares who came by earlier imports with the list. Without anybody the list is not even looked at. */
  private async findMissing(importId: string): Promise<IMissingPeople> {
    const sourcePageId = await this.findInstatusPage(importId);
    const [page = null] = await this.store.reader.readAll<IArrivalPage>({
      sql: 'SELECT id, suppressionKey FROM page ORDER BY id LIMIT 1',
      values: [],
    });
    const none = { page, sourcePageId: '', people: [], broughtCount: 0 };
    if (page === null || sourcePageId === null)
      return { ...none, otherPageCount: 0, readings: noDifference };
    const { otherPageCount, people } = await this.readBrought(page.id, sourcePageId);
    if (people.length === 0)
      return { ...none, sourcePageId, otherPageCount, readings: noDifference };
    const { hashes, readings } = await this.readPresent(importId, page.suppressionKey);
    return {
      ...{ page, sourcePageId, otherPageCount, broughtCount: people.length, readings },
      people: people.filter(
        ({ addressHash, channel }) => !hashes.has(toSeenHash(channel, addressHash)),
      ),
    };
  }

  /** @returns the id of the page at Instatus; `null` for an import from another service. */
  private async findInstatusPage(importId: string): Promise<string | null> {
    const [start] = await this.staging.list(importId, ImportItemKind.import, '', 1);
    const isInstatus =
      start !== undefined && readImportSource(start.document) === instatusApi.source;
    return isInstatus ? start.externalId : null;
  }

  /** Goes through everybody who is here, some hundreds at a time: no index knows how somebody came. */
  private async readBrought(pageId: string, sourcePageId: string): Promise<IBroughtPeople> {
    const people: ILookedAtRow[] = [];
    let otherPageCount = 0;
    let lastId = '';
    for (;;) {
      const rows = await this.store.reader.readAll<ILookedAtRow>({
        // The plus keeps the order by the id: by the page each piece would read and sort everybody.
        sql: `SELECT id, channel, addressHash, consentJson ->> 'importPageId' AS importPageId, ${isBroughtSql} AS isBrought
  FROM subscriber WHERE id > ?1 AND +pageId = ?2 ORDER BY id LIMIT ?3`,
        values: [lastId, pageId, instatusPeople.lookedAtOnce],
      });
      const last = rows.at(-1);
      if (last === undefined) return { people, otherPageCount };
      lastId = last.id;
      const brought = rows.filter(({ isBrought }) => isBrought === 1);
      const ours = brought.filter(({ importPageId }) => importPageId === sourcePageId);
      people.push(...ours);
      otherPageCount += brought.length - ours.length;
      await letOthersWork();
    }
  }

  /**
   * Reads who is in the list. The address counts and not the id there, which stays when somebody's address is changed or removed.
   */
  private async readPresent(importId: string, suppressionKey: string): Promise<IPresentPeople> {
    const hashes = new Set<string>();
    const idsByReading: Array<ReadonlySet<string>> = [];
    for (const kind of [activeSubscriber, recountedSubscriber] as const) {
      const ids = new Set<string>();
      for await (const batch of this.staging.readBatches(importId, kind, subscribersAtOnce)) {
        const found = await Promise.all(
          batch.map(({ document }) => hashPerson(document, suppressionKey)),
        );
        found.flat().forEach((hash) => hashes.add(hash));
        batch.forEach(({ externalId }) => ids.add(externalId));
      }
      idsByReading.push(ids);
    }
    const [first = hashes, second = hashes] = idsByReading;
    const strangers = [...second].filter((id) => !first.has(id)).map(toInstatusPersonId);
    const readings = {
      isAnyLost: [...first].some((id) => !second.has(id)),
      strangerCount: new Set(strangers).size,
    };
    return { hashes, readings };
  }
}

/** @returns whether more are missing than can be believed; `null` when not. */
function findCountDoubt(broughtCount: number, missingCount: number): MissingDoubt | null {
  const { believedAlways, believedShare } = instatusPeople;
  const mostBelieved = Math.max(believedAlways, broughtCount * believedShare);
  return missingCount > mostBelieved ? MissingDoubt.tooMany : null;
}

/** @returns the hash of somebody of the list, with their channel; none for one without an address. */
async function hashPerson(
  person: StagedSubscriber,
  suppressionKey: string,
): Promise<readonly string[]> {
  const channel = findStatuspageChannel(person);
  const address = channel === null ? null : readStatuspageAddress(person, channel);
  if (channel === null || address === null) return [];
  return [toSeenHash(channel, await hashSubscriberAddress(suppressionKey, address))];
}

/** Gives whatever else waits its turn: the database of Node answers at once. */
function letOthersWork(): Promise<void> {
  return pause(0, new AbortController().signal);
}
