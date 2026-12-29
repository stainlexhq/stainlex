import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IncidentState } from '../enums/incident-state.enum.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
  readSpans,
} from './status-components-fixture.spec-support.js';
import { describeOpening, hour, say, span } from './status-incidents-fixture.spec-support.js';
import type { IStatusStoreDatabases } from './status-store-fixture.spec-support.js';

/** The tests of incidents that are deleted. */
function defineDeleteTests(databases: IStatusStoreDatabases): void {
  it('keeps the hours of a deleted incident that was on the page', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    firstClock.nowMs = hour(4);
    const opening = describeOpening('investigating', { components: [say(api, 'major_outage')] });
    const { target } = await incidents.open(describeRequest('i'), opening);
    firstClock.nowMs = hour(5);

    await incidents.delete(describeRequest('d'), target.id);

    expect(await readSpans(first, api)).toEqual([
      span('operational', 0, 4),
      span('major_outage', 4, 5),
      span('operational', 5, null),
    ]);
  });

  it('takes the hours of a deleted backfill back out of the uptime', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    firstClock.nowMs = hour(9);
    const components = [say(api, 'major_outage')];

    // One before the record of the component, and one in it.
    for (const start of [-9, 2]) {
      const times = { startedAt: hour(start), displayAt: hour(start + 1) };
      const past = describeOpening('resolved', { ...times, components });
      const { target } = await incidents.open(describeRequest(`i${String(start)}`), past);
      expect(await readSpans(first, api)).not.toHaveLength(1);
      await incidents.delete(describeRequest(`d${String(start)}`), target.id);
      expect(await readSpans(first, api)).toEqual([span('operational', 0, null)]);
    }
  });
}

/** The test of two servers whose clocks differ. */
function defineClockTests(databases: IStatusStoreDatabases): void {
  it('never lets two spans overlap when the clocks of two servers differ', async () => {
    const { first, firstClock, secondClock, firstContent, secondContent } =
      await openComponentServers(databases);
    const { target: api } = await firstContent.components.create(describeRequest('c'), {
      ...{ name: 'API', ownStatus: ComponentStatus.partialOutage },
    });
    firstClock.nowMs = hour(3);
    const outage = describeOpening('investigating', { components: [say(api.id, 'major_outage')] });
    const { target } = await firstContent.incidents.open(describeRequest('i'), outage);
    secondClock.nowMs = hour(1);
    const end = { state: 'resolved' as IncidentState, message: 'Over.' };
    await secondContent.incidents.update(describeRequest('r'), target.id, end);
    secondClock.nowMs = hour(2);
    await secondContent.components.change(describeRequest('s'), api.id, {
      ownStatus: ComponentStatus.operational,
    });

    expect(await readSpans(first, api.id)).toEqual([
      span('partial_outage', 0, 2),
      span('operational', 2, null),
    ]);
  });
}

/**
 * The tests of what stays in uptime when an incident goes, and when clocks disagree (F50, design part 2 §7 and §8.4).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineIncidentUptimeTests(databases: IStatusStoreDatabases): void {
  defineDeleteTests(databases);
  defineClockTests(databases);
}
