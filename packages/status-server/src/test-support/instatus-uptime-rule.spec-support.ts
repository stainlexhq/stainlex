import { ComponentStatus } from '@stainlex/status';

import type { IStagedIncident, IStagedOutage } from '../interfaces/i-staged-documents.js';

/** What `/uptime` says of one component or group. */
interface IInstatusComponentUptime {
  id: string;
  uptime: number;
  isParent: boolean;
  children: IInstatusComponentUptime[];
}

/** An answer of `/uptime`. */
export interface IInstatusUptime {
  start: string;
  end: string;
  components: IInstatusComponentUptime[];
}

/** From one moment to another. */
interface IRange {
  startMs: number;
  endMs: number;
}

const minuteMs = 60_000;

/** @returns what an outage takes off: by its status, or the percentage of the update that began it. */
function readWeight(outage: IStagedOutage, incidents: readonly IStagedIncident[]): number {
  const update = incidents
    .find(({ id }) => id === outage.incidentId)
    ?.incident_updates.find(({ display_at }) => display_at === outage.startedAt);
  const said = update?.affected_components?.find(({ code }) => code === outage.componentId);
  if (said?.own_percentage !== undefined) return said.own_percentage / 100;
  if (outage.status === ComponentStatus.majorOutage) return 1;
  return outage.status === ComponentStatus.partialOutage ? 0.3 : 0;
}

/**
 * Works a figure out as Instatus does, which is not how it is done here: in whole minutes, the minute of the end counted too, and with
 * percentages of their own (raw 21 §7).
 *
 * @param outages - the staged outages of one component.
 * @param incidents - the staged incidents.
 * @param range - the time it is for.
 * @returns the uptime in per cent, with two digits.
 */
export function workOutInstatusPercent(
  outages: readonly IStagedOutage[],
  incidents: readonly IStagedIncident[],
  { endMs, startMs }: IRange,
): number {
  const weights = new Map<number, number>();
  for (const outage of outages) {
    const weight = readWeight(outage, incidents);
    const from = Math.max(startMs, Date.parse(outage.startedAt));
    const to = Math.min(endMs, outage.endedAt === null ? endMs : Date.parse(outage.endedAt));
    if (to <= from) continue;
    for (let at = Math.floor(from / minuteMs); at <= Math.floor(to / minuteMs); at += 1) {
      weights.set(at, Math.max(weights.get(at) ?? 0, weight));
    }
  }
  const lost = [...weights.values()].reduce((sum, weight) => sum + weight, 0);
  const total = (endMs - startMs) / minuteMs;
  return Math.round((1 - lost / total) * 10_000) / 100;
}
