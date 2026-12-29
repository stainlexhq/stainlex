import { expect, it } from 'vitest';

import type { IncidentState } from '../enums/incident-state.enum.js';
import {
  createComponents,
  describeRequest,
  openComponentServers,
  readComponent,
  readSpans,
} from './status-components-fixture.spec-support.js';
import {
  countRows,
  describeOpening,
  requestAs,
  requireRead,
  say,
} from './status-incidents-fixture.spec-support.js';
import { type IStatusStoreDatabases, startMs } from './status-store-fixture.spec-support.js';

/**
 * The tests of a draft from its first failure to its publishing (F50, design part 2 §6.5).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineIncidentDraftTests(databases: IStatusStoreDatabases): void {
  it('keeps a draft from readers, and publishes it with what it says', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = '', web = ''] = await createComponents(firstContent, 'API', 'Web');
    const opening = describeOpening('draft', {
      message: 'The API fails.',
      components: [say(api, 'partial_outage')],
    });
    const { target } = await incidents.open(requestAs('monitor', 'd'), opening);
    firstClock.nowMs = startMs + 1000;
    await incidents.update(requestAs('monitor', 'join'), target.id, {
      components: [say(web, 'partial_outage')],
    });
    expect(await requireRead(firstContent, target.id)).toMatchObject({
      ...{ state: 'draft', publishedAt: null, isAutomatic: true, impact: 'major' },
      components: [say(api, 'partial_outage'), say(web, 'partial_outage')],
    });
    expect(await countRows(first, 'incidentUpdate', 'isPublic = 1')).toBe(0);

    await incidents.update(describeRequest('p'), target.id, {
      state: 'investigating' as IncidentState,
      components: [say(web, 'operational')],
    });

    const incident = await requireRead(firstContent, target.id);
    expect(incident).toMatchObject({
      ...{ state: 'investigating', publishedAt: startMs + 1000, isAutomatic: false },
      ...{ origin: 'monitor', isBackfilled: false },
    });
    expect(incident.updates.filter(({ isPublic }) => isPublic)).toMatchObject([
      { body: 'The API fails.', components: [{ id: api }, { id: web, newStatus: 'operational' }] },
    ]);
    expect((await readComponent(firstContent, api)).shownStatus).toBe('partial_outage');
    expect((await readComponent(firstContent, web)).shownStatus).toBe('operational');
  });

  it('publishes a dismissed draft after all, and counts from its first failure', async () => {
    const { first, firstClock, firstContent } = await openComponentServers(databases);
    const { incidents } = firstContent;
    const [api = ''] = await createComponents(firstContent, 'API');
    const draft = describeOpening('draft', { components: [say(api, 'major_outage')] });
    const { id } = (await incidents.open(requestAs('monitor', 'd'), draft)).target;
    await incidents.update(describeRequest('x'), id, { state: 'dismissed' as IncidentState });
    firstClock.nowMs += 60_000;
    const publishing = { state: 'investigating' as IncidentState };
    await expect(incidents.update(requestAs('monitor', 'm'), id, publishing)).rejects.toMatchObject(
      { refusal: 'moveNotAllowed' },
    );

    await incidents.update(describeRequest('p'), id, publishing);

    const { startedAt, updates } = await requireRead(firstContent, id);
    expect(startedAt).toBe(startMs);
    expect(updates.at(-1)).toMatchObject({ body: 'We are looking.', isPublic: true });
    const spans = await readSpans(first, api);
    expect(spans.at(-1)).toMatchObject({ status: 'major_outage', startedAt: startMs });
  });
}
