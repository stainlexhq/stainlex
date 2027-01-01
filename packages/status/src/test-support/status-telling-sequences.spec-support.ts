import { expect, it } from 'vitest';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IIncidentUpdateFields } from '../interfaces/i-incident-update-fields.js';
import { toSubscriberDeletion } from '../services/subscriber-deletion.function.js';
import { ProcessSwitch } from './process-switch.spec-support.js';
import { buildClockwork } from './status-clock-fixture.spec-support.js';
import { say } from './status-incidents-fixture.spec-support.js';
import {
  CountingRandom,
  type IStatusStoreDatabases,
  startMs,
} from './status-store-fixture.spec-support.js';
import {
  addPerson,
  addUpdate,
  type ITellingServers,
  minuteMs,
  openIncident,
  openTellingServers,
  publishAll,
  requestOf,
  suppress,
  toId,
} from './status-telling-fixture.spec-support.js';

/** How many sequences there are, and how long each is. */
const [sequenceCount, stepCount] = [20, 80];

const { investigating, identified, resolved } = IncidentState;
const { member, token, monitor } = ChangeActorKind;

/** A delivery that waits, as a sender finds it. */
interface IWaitingDelivery {
  occasion: string;
  noticeId: string;
  subscriberId: string;
}

/** An incident that is there, with the ids of its updates. */
type KnownIncident = readonly [string, string[]];

/** One random sequence of people who report, join, leave and are told, on two servers that can die. */
class TellingSequence {
  /** Every message that went out, as `update to person`. */
  readonly sent: string[] = [];

  /** Who must get nothing: whoever left, never confirmed, or has a dead address. */
  private readonly silentIds = new Set<string>();

  /** The updates of which nobody is to be told. */
  private readonly quietIds = new Set<string>();

  private incidents: KnownIncident[] = [];

  /** The incidents that began when the servers started. */
  private readonly earlyIds = new Set<string>();

  private readonly people: string[] = [];

  private count = 0;

  private readonly random: CountingRandom;

  constructor(
    private readonly servers: ITellingServers,
    seed: number,
  ) {
    this.random = new CountingRandom(seed);
  }

  /** Does one random thing. */
  async step(): Promise<void> {
    this.count += 1;
    const deeds: Array<() => Promise<void>> = [
      (): Promise<void> => this.open(),
      (): Promise<void> => this.update(),
      (): Promise<void> => this.update(),
      (): Promise<void> => this.thinkAgain(),
      (): Promise<void> => this.delete(),
      (): Promise<void> => this.join(),
      (): Promise<void> => this.join(),
      (): Promise<void> => this.leave(),
      (): Promise<void> => publishAll(this.servers.database),
      (): Promise<void> => this.passTime(),
      (): Promise<void> => this.release(),
      (): Promise<void> => this.release(),
      (): Promise<void> => this.send(),
      (): Promise<void> => this.send(),
    ];
    await this.pick(deeds)();
  }

  private pick<T>(choices: readonly T[]): T {
    const choice = choices[Math.floor(this.random.nextFloat() * choices.length)];
    if (choice === undefined) throw new Error('nothing to pick');
    return choice;
  }

  /** @returns what an update says of a component, and whether people are to be told of it. */
  private chooseFields(
    updateId: string,
  ): Required<Pick<IIncidentUpdateFields, 'components' | 'isTellingWanted'>> {
    const { componentId, otherComponentId } = this.servers;
    const isTellingWanted = this.pick([true, true, false]);
    if (!isTellingWanted) this.quietIds.add(updateId);
    const id = this.pick([componentId, otherComponentId]);
    return { components: [say(id, 'major_outage')], isTellingWanted };
  }

  private async open(): Promise<void> {
    const name = `i${String(this.count)}x`;
    const updateId = toId(`${name}1`);
    const fields = this.chooseFields(updateId);
    await openIncident(this.servers, name, fields, this.pick([member, token, monitor]));
    this.incidents.push([toId(name), [updateId]]);
    if (this.servers.firstClock.nowMs === startMs) this.earlyIds.add(toId(name));
  }

  private async update(): Promise<void> {
    if (this.incidents.length === 0) return;
    const [incidentId, updateIds] = this.pick(this.incidents);
    const name = `u${String(this.count)}x`;
    const state = this.pick([investigating, identified, resolved]);
    const { components, isTellingWanted } = this.chooseFields(toId(name));
    const said = state === resolved ? {} : { components };
    // Some come late: they are dated to when the servers started, right behind the first update of that time.
    const isLate = this.earlyIds.has(incidentId) && this.pick([true, false]);
    const time = isLate ? { displayAt: startMs } : {};
    await addUpdate(this.servers, incidentId, name, { ...said, ...time, state, isTellingWanted });
    updateIds.push(toId(name));
  }

  /** Switches the telling of an update on or off. */
  private async thinkAgain(): Promise<void> {
    if (this.incidents.length === 0) return;
    const [incidentId, updateIds] = this.pick(this.incidents);
    const updateId = this.pick(updateIds);
    const isTellingWanted = this.pick([true, false]);
    const request = requestOf(member, `think ${String(this.count)}`);
    const { incidents } = this.servers.firstContent;
    await incidents.editUpdate(request, incidentId, updateId, { isTellingWanted });
    // Once somebody was told, the others hear the same.
    const isTold = this.sent.some((line) => line.startsWith(updateId));
    if (isTellingWanted) this.quietIds.delete(updateId);
    else if (!isTold) this.quietIds.add(updateId);
  }

  private async delete(): Promise<void> {
    if (this.incidents.length === 0 || this.pick([true, false])) return;
    const [incidentId, updateIds] = this.pick(this.incidents);
    const request = requestOf(member, `delete ${String(this.count)}`);
    await this.servers.secondContent.incidents.delete(request, incidentId);
    this.incidents = this.incidents.filter(([id]) => id !== incidentId);
    updateIds.forEach((id) => this.quietIds.add(id));
  }

  private async join(): Promise<void> {
    const { componentId, otherComponentId } = this.servers;
    const id = `p${String(this.count)}`;
    const state = this.pick(['active', 'active', 'active', 'unconfirmed', 'quarantined']);
    const componentIds = this.pick([[], [componentId], [otherComponentId, componentId]]);
    await addPerson(this.servers, id, { state, componentIds });
    this.people.push(id);
    const isSuppressed = this.pick([true, false, false, false]);
    if (isSuppressed) await suppress(this.servers, id);
    if (isSuppressed || state !== 'active') this.silentIds.add(id);
  }

  private async leave(): Promise<void> {
    if (this.people.length === 0) return;
    const id = this.pick(this.people);
    const leaver = { sql: 'SELECT id FROM subscriber WHERE id = ?1', values: [id] };
    await this.servers.first.outsideWrites.write(toSubscriberDeletion(leaver));
    this.silentIds.add(id);
  }

  private passTime(): Promise<void> {
    const { firstClock, secondClock, gate } = this.servers;
    firstClock.nowMs += this.pick([1, 1, 3]) * minuteMs;
    secondClock.nowMs = firstClock.nowMs;
    gate.isOpen = this.pick([true, true, false]);
    return Promise.resolve();
  }

  /** Both servers let go what may go at once, or one does and dies. */
  private async release(): Promise<void> {
    const { firstClock, firstClockwork, gate, secondClockwork } = this.servers;
    if (this.pick([true, true, false])) {
      const both = [firstClockwork, secondClockwork];
      await Promise.all(both.map(({ noticeRelease }) => noticeRelease.releaseDue('page')));
      return;
    }
    const processSwitch = new ProcessSwitch({ atWrite: 1, isWritten: this.pick([true, false]) });
    const database = processSwitch.wrapDatabase(this.servers.database);
    const { noticeRelease } = buildClockwork(database, firstClock, gate);
    await noticeRelease.releaseDue('page').catch((error: unknown) => {
      if (!processSwitch.isStopped) throw error;
    });
  }

  /** Sends a few messages, as a sender would. */
  private async send(): Promise<void> {
    const { database } = this.servers;
    const waiting = await database.readAll<IWaitingDelivery>({
      sql: `SELECT occasion, noticeId, subscriberId FROM delivery JOIN notice ON notice.id = noticeId
  WHERE state = 'waiting' ORDER BY subscriberId, noticeId LIMIT 3`,
      values: [],
    });
    for (const { occasion, noticeId, subscriberId } of waiting) {
      expect(this.silentIds.has(subscriberId), subscriberId).toBe(false);
      expect(this.quietIds.has(occasion), occasion).toBe(false);
      const sql = "UPDATE delivery SET state = 'sent' WHERE noticeId = ?1 AND subscriberId = ?2";
      await database.writeBatch([{ sql, values: [noticeId, subscriberId] }]);
      this.sent.push(`${occasion} to ${subscriberId}`);
    }
  }
}

/**
 * The test of random sequences (F50, design part 3 §19).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineTellingSequenceTests(databases: IStatusStoreDatabases): void {
  it('has at most one notice per update and person', async () => {
    let sentCount = 0;
    for (let seed = 1; seed <= sequenceCount; seed += 1) {
      const servers = await openTellingServers(databases);
      const sequence = new TellingSequence(servers, seed);
      for (let step = 0; step < stepCount; step += 1) await sequence.step();

      const { sent } = sequence;
      expect(new Set(sent).size, `seed ${String(seed)}`).toBe(sent.length);
      const twice = await servers.first.reader.readAll({
        sql: `SELECT occasion, subscriberId FROM delivery JOIN notice ON notice.id = noticeId
  GROUP BY occasion, subscriberId HAVING COUNT(*) > 1`,
        values: [],
      });
      expect(twice, `seed ${String(seed)}`).toEqual([]);
      sentCount += sent.length;
    }
    expect(sentCount).toBeGreaterThan(100);
  });
}
