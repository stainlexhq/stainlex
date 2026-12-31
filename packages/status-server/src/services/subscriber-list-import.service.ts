import {
  type IChangeActor,
  type ILease,
  labelComponents,
  LeaseName,
  SubscriberState,
} from '@stainlex/status';

import { subscribersAtOnce } from '../constants/import-rules.constant.js';
import { subscriberListWords as words } from '../constants/subscriber-list-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import { ImportUnderWayException } from '../exceptions/import-under-way.exception.js';
import { SubscriberListRefusedException } from '../exceptions/subscriber-list-refused.exception.js';
import type { IArrivingSubscriber, IArrivalRun } from '../interfaces/i-arriving-subscriber.js';
import type { IOwnerProof } from '../interfaces/i-owner-proof.js';
import type {
  IOpenSubscriberList,
  IOwnerWords,
  ISubscriberListImport,
  ISubscriberListImportParts,
  ISubscriberListProblem,
  ISubscriberListReading,
  ISubscriberListRequest,
  SubscriberListRow,
} from '../interfaces/i-subscriber-list.js';
import { indexComponentNames } from './component-names.function.js';
import { readListDate } from './list-date.function.js';
import { longestProof } from './subscriber-csv.service.js';
import { countArriving, toSubscriberImportLine } from './subscriber-import-line.function.js';

/** How many rows that stay behind are named; the others are a number. */
const problemsNamed = 50;

/** A component or a group, as far as it takes to name it. */
interface INamedRow {
  id: string;
  name: string;
}

/** A component with its group. */
interface IComponentNameRow extends INamedRow {
  groupId: string | null;
}

/** One pass over a list. */
interface IListPass {
  run: IArrivalRun;
  problemCount: number;
  problems: ISubscriberListProblem[];
}

/**
 * Imports a list of subscribers from a CSV file (F50, SP-87, design part 3 §13).
 *
 * @remarks
 * - **A row with a proof comes over with it.** Any other is asked once, by the server and not by this.
 * - **It counts first, and then writes by the same rules,** so that what a person sees before is what happens.
 * - **Whoever has a proof goes first.** An address that is in the list twice, once without, is then not asked.
 */
export class SubscriberListImportService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: ISubscriberListImportParts) {}

  /**
   * Imports a list, or says what would become of it.
   *
   * @param actor - who does it, for the change log.
   * @param request - the file, and what an owner says of it.
   * @returns how many people became what, and the rows that stay behind.
   * @throws {SubscriberListRefusedException} when the file, or what is said of it, cannot be read. Nobody was written then.
   * @throws {ImportUnderWayException} when another import runs.
   */
  async import(
    actor: IChangeActor,
    { bytes, isDryRun, ownerWords }: ISubscriberListRequest,
  ): Promise<ISubscriberListImport> {
    const list = this.parts.lists.open(bytes);
    const reading: ISubscriberListReading = {
      componentIds: await this.readComponents(),
      owner: ownerWords === null ? null : await this.readOwner(ownerWords),
    };
    const planned = await this.pass(list, reading, null);
    const { page } = planned.run;
    if (page === null) throw new SubscriberListRefusedException(words.noPage);
    const isNews = countArriving(planned.run.counts) > 0;
    if (isDryRun || !isNews) return toResult(list, planned, !isDryRun);
    return this.withLease(async (lease) => {
      const line = toSubscriberImportLine(this.parts.random, page.id, actor, planned.run.counts);
      await this.parts.store.outsideWrites.writeLogged(line, []);
      return toResult(list, await this.pass(list, reading, lease), true);
    });
  }

  /** Goes through the whole list: first those with a proof, then those who are asked. With a lease it writes them. */
  private async pass(
    list: IOpenSubscriberList,
    reading: ISubscriberListReading,
    lease: ILease | null,
  ): Promise<IListPass> {
    const run = await this.parts.arrivals.open(lease !== null);
    const pass: IListPass = { run, problemCount: 0, problems: [] };
    for (const isAsking of [false, true]) {
      const rows = this.parts.lists.readRows(list, reading);
      const people = this.pickPeople(rows, isAsking, isAsking ? null : pass);
      for (const batch of toBatches(people)) await this.takeBatch(run, batch, lease);
    }
    return pass;
  }

  /** Picks those with a proof, or those without, and notes the rows that stay behind when there is a pass to note them in. */
  private *pickPeople(
    rows: Iterable<SubscriberListRow>,
    isAsking: boolean,
    pass: IListPass | null,
  ): Generator<IArrivingSubscriber, void, undefined> {
    for (const { person, problem } of rows) {
      if (problem !== null) {
        if (pass !== null) noteProblem(pass, problem);
      } else if ((person.state === SubscriberState.unconfirmed) === isAsking) {
        yield person;
      }
    }
  }

  private async takeBatch(
    run: IArrivalRun,
    batch: readonly IArrivingSubscriber[],
    lease: ILease | null,
  ): Promise<void> {
    if (lease !== null && !(await this.parts.store.leases.renew(lease))) {
      throw new ImportUnderWayException();
    }
    await this.parts.arrivals.take(run, batch);
  }

  private async withLease<TResult>(work: (lease: ILease) => Promise<TResult>): Promise<TResult> {
    const { leases } = this.parts.store;
    const lease = await leases.take(LeaseName.import);
    if (lease === null) throw new ImportUnderWayException();
    try {
      return await work(lease);
    } finally {
      await leases.giveUp(lease);
    }
  }

  /** @returns every component by the name that the export gives it; of two with one name the one that is on the page. */
  private async readComponents(): Promise<ReadonlyMap<string, string>> {
    const { reader } = this.parts.store;
    const [components, groups] = await Promise.all([
      reader.readAll<IComponentNameRow>({
        sql: 'SELECT id, name, groupId FROM component ORDER BY archivedAt IS NULL, position, id',
        values: [],
      }),
      reader.readAll<INamedRow>({ sql: 'SELECT id, name FROM componentGroup', values: [] }),
    ]);
    return indexComponentNames([...labelComponents(components, groups)]);
  }

  /** Reads what an owner says of the whole list, and finds them among the team. */
  private async readOwner({ confirmedOn, email, text }: IOwnerWords): Promise<IOwnerProof> {
    const said = text.trim();
    if (said === '' || said.length > longestProof) {
      throw new SubscriberListRefusedException(words.ownerWords);
    }
    const confirmedAt = readListDate(confirmedOn.trim());
    if (confirmedAt === null || confirmedAt > this.parts.clock.now().getTime()) {
      throw new SubscriberListRefusedException(words.ownerDate);
    }
    const [owner] = await this.parts.store.reader.readAll<Pick<INamedRow, 'id'>>({
      sql: `SELECT id FROM member WHERE lower(email) = lower(?1) AND role = '${MemberRole.owner}' AND disabledAt IS NULL`,
      values: [email.trim()],
    });
    if (owner === undefined) throw new SubscriberListRefusedException(words.noOwner);
    return { ownerId: owner.id, text: said, confirmedAt };
  }
}

/** Cuts people into pieces of which each is one write. */
function* toBatches(
  people: Iterable<IArrivingSubscriber>,
): Generator<IArrivingSubscriber[], void, undefined> {
  let batch: IArrivingSubscriber[] = [];
  for (const person of people) {
    batch.push(person);
    if (batch.length === subscribersAtOnce) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length > 0) yield batch;
}

function noteProblem(pass: IListPass, problem: ISubscriberListProblem): void {
  pass.problemCount += 1;
  if (pass.problems.length < problemsNamed) pass.problems.push(problem);
}

function toResult(
  { ignoredColumns }: IOpenSubscriberList,
  { problemCount, problems, run }: IListPass,
  isRecorded: boolean,
): ISubscriberListImport {
  return { isRecorded, counts: run.counts, problemCount, problems, ignoredColumns };
}
