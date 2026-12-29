import type { IDowntimeOpening } from '../interfaces/i-downtime-opening.js';
import type { IStatusClockServices } from '../interfaces/i-status-clock-services.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { ICatchUpGate } from '../ports/catch-up-gate.port.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { createStatusClockServices } from '../status-clock.module.js';
import { createStatusStore } from '../status-store.module.js';
import {
  createComponents,
  type IComponentServers,
  openComponentServers,
} from './status-components-fixture.spec-support.js';
import {
  CountingRandom,
  type IStatusStoreDatabases,
  type SettableClock,
} from './status-store-fixture.spec-support.js';

/** Two servers whose clocks do their work, on a page with one component. */
export interface IClockServers extends IComponentServers {
  /** What the first server does by itself. */
  firstClockwork: IStatusClockServices;
  /** What the second server does by itself. */
  secondClockwork: IStatusClockServices;
  /** Says whether the clock may change the page. */
  gate: SettableGate;
  /** The component. */
  componentId: string;
}

/** A gate that a test opens and shuts. */
export class SettableGate implements ICatchUpGate {
  isOpen = true;

  isCaughtUp(): Promise<boolean> {
    return Promise.resolve(this.isOpen);
  }
}

/** Opens two servers with one component. */
export async function openClockServers(databases: IStatusStoreDatabases): Promise<IClockServers> {
  const servers = await openComponentServers(databases);
  const [componentId = ''] = await createComponents(servers.firstContent, 'API');
  const gate = new SettableGate();
  const { first, second, firstClock, secondClock } = servers;
  const random = new CountingRandom(11);
  return {
    ...servers,
    firstClockwork: createStatusClockServices(first, gate, { clock: firstClock, random }),
    secondClockwork: createStatusClockServices(second, gate, { clock: secondClock, random }),
    gate,
    componentId,
  };
}

/** The ids of what {@link buildClockwork} makes; shared, so that no two are the same. */
const interruptedRandom = new CountingRandom(13);

/** Builds the clock's work over a connection that a test has its hand in. */
export function buildClockwork(
  database: IStatusDatabase,
  clock: SettableClock,
  gate: ICatchUpGate,
): IStatusClockServices {
  const parts = { clock, random: interruptedRandom };
  return createStatusClockServices(createStatusStore(database, parts), gate, parts);
}

/** @returns the statement by which the monitor says how a component's checks do (task 1763). */
export function setSignal(componentId: string, state: string): IStatusStatement {
  return {
    sql: `INSERT INTO signal (componentId, state) VALUES (?1, ?2)
  ON CONFLICT (componentId) DO UPDATE SET state = excluded.state`,
    values: [componentId, state],
  };
}

/** The switches of a downtime that starts or ends only by hand. */
export const byHand: Record<'start' | 'end', Partial<IDowntimeOpening>> = {
  start: { isStartAutomatic: false },
  end: { isEndAutomatic: false },
};
