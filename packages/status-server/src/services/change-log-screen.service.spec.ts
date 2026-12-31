import {
  ChangeActorKind,
  ComponentStatus,
  type IContentRequest,
  IncidentImpact,
  IncidentState,
  TemplateKind,
} from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { MemberRole } from '../enums/member-role.enum.js';
import { ApiKeyScope } from '../enums/api-key-scope.enum.js';
import { ApiKeyService } from './api-key.service.js';
import { WebCryptoSecretSource } from './web-crypto.secret-source.js';
import {
  findComponentId,
  hourMs,
  planDowntime,
  plannedStart,
} from '../test-support/downtime-screens.spec-support.js';
import { IncidentScreens } from '../test-support/incident-screens.spec-support.js';
import { readWords } from '../test-support/sent-page.spec-support.js';

let screens: IncidentScreens;
beforeEach(async () => {
  screens = await IncidentScreens.open();
});
afterEach(async () => {
  await screens.close();
});

/** Opens the log and gives what a person reads there, without the menu. */
async function readLog(query = '', role: string = MemberRole.viewer): Promise<string> {
  const html = await screens.open(`/log${query}`, role);
  return readWords(html.slice(html.indexOf('<main')));
}

/** @returns the id at the end of an address. */
function toId(address: string): string {
  return address.split('/').at(-1) ?? '';
}

describe('ChangeLogScreenService (F50, task 1768)', () => {
  it('says who did what and when, the newest first', async () => {
    const id = await findComponentId(screens, 'Webhooks');
    await screens.content.components.change(screens.asMember('editor'), id, {
      ownStatus: ComponentStatus.partialOutage,
    });
    screens.wait(5);
    const address = await screens.openIncident();
    await screens.content.incidents.update(screens.asMember('editor'), toId(address), {
      state: IncidentState.monitoring,
      message: 'It is getting better.',
    });

    const words = await readLog();
    expect(words).toMatch(
      /14:17 The editor posted an update to Some card payments are failing \(Monitoring\) .*14:17 The owner reported Some card payments are failing .*14:12 The editor set Webhooks from Operational to Partial outage/,
    );
    expect(words).toContain('Today');
  });

  it('says what an import brought over', async () => {
    const { componentDayImports, componentImports, eventImports, templateImports } =
      screens.content;
    const { change } = screens.asMember('owner');
    const actor = { kind: ChangeActorKind.import, id: null };
    const request = (id: string): IContentRequest => ({
      seenRevision: null,
      change: { ...change, id, actor },
    });
    const part = { description: null, position: 90, createdAtMs: 0, updatedAtMs: 0 };
    await componentImports.writeGroups(request('groups'), [
      { ...part, id: 'group0000001', name: 'Apps' },
    ]);
    await componentImports.writeComponents(request('components'), [
      {
        ...{ ...part, id: 'component001', name: 'App', groupId: null, startDate: null },
        ...{ ownStatus: ComponentStatus.operational, ownStatusSinceMs: 0 },
        ...{ isUptimeShown: true, isShownOnlyWhenDegraded: false },
      },
    ]);
    await componentDayImports.write(request('days'), [
      { componentId: 'component001', day: '2020-01-01', majorSeconds: 0, partialSeconds: 0 },
    ]);
    const event = {
      ...{ name: 'Old', impact: IncidentImpact.none, impactOverride: null, metadataJson: null },
      ...{ createdAt: 1, updatedAt: 1 },
      updates: [
        {
          ...{ id: 'update000001', state: IncidentState.resolved, body: 'Over.', components: [] },
          ...{ displayAt: 1, createdAt: 1 },
        },
      ],
    };
    await eventImports.writeDowntimes(request('downtimes'), [
      {
        ...{ ...event, id: 'downtime0001', scheduledFor: 1, scheduledUntil: 2 },
        updates: event.updates.map((update) => ({
          ...{ ...update, id: 'update000002', state: IncidentState.completed },
        })),
        ...{ componentIds: [], claimedIds: [], isReleasingComponents: true },
        ...{ isStartAutomatic: false, isEndAutomatic: false },
      },
    ]);
    await eventImports.writeIncidents(request('incidents'), [
      { ...event, id: 'incident0001', startedAt: 1, postmortem: null },
    ]);
    await eventImports.rebuildSpans(request('spans'), []);
    await templateImports.write(request('templates'), [
      {
        ...{ id: 'template0001', name: 'Usual', title: 'Usual', body: 'Text.', isTold: true },
        ...{ kind: TemplateKind.incident, state: IncidentState.investigating, componentIds: [] },
      },
    ]);

    expect(await readLog()).toMatch(
      /The import brought over templates .*The import brought over what components showed .*The import brought over incidents .*The import brought over planned downtime .*The import brought over the uptime of past days .*The import brought over components .*The import brought over groups of components/,
    );
  });

  it('keeps the old text of an edited update, and of a deleted incident', async () => {
    const address = await screens.openIncident({ message: 'We <b>look</b> into it.' });
    const { updates } = await screens.read(address);
    const { incidents } = screens.content;
    await incidents.editUpdate(screens.asMember('editor'), toId(address), updates[0]?.id ?? '', {
      message: 'We found it.',
    });
    expect(await readLog()).toContain(
      'corrected an update of Some card payments are failing What stood there before Text We &lt;b&gt;look&lt;/b&gt; into it.',
    );

    await incidents.delete(screens.asMember('editor'), toId(address));
    const html = await screens.open('/log', MemberRole.viewer);
    const words = readWords(html);
    expect(words).toContain('The editor deleted Some card payments are failing What was deleted');
    expect(words).toContain('We found it.');
    // What is gone has no screen, so nothing links to it.
    expect(html).not.toContain(`href="${address}"`);
    expect(words).toContain('The owner reported Some card payments are failing');
  });

  it('tells the publishing of a draft from an update', async () => {
    const address = await screens.openDraft();
    screens.wait(3);
    const { incidents } = screens.content;
    await incidents.update(screens.asMember('editor'), toId(address), {
      state: IncidentState.investigating,
    });
    screens.wait(3);
    await incidents.update(screens.asMember('editor'), toId(address), {
      state: IncidentState.resolved,
      message: 'It works again.',
    });

    const words = await readLog();
    expect(words).toContain('The monitor prepared the draft Problem with Payments API');
    expect(words).toContain('The editor published the draft Problem with Payments API');
    expect(words).toContain('The editor resolved Problem with Payments API');
  });

  it('names a component by its name in every change, never by its id', async () => {
    const id = await findComponentId(screens, 'Webhooks');
    const { components, componentGroups, componentOrder } = screens.content;
    const { target } = await componentGroups.create(screens.asMember('owner'), { name: 'Money' });
    await componentGroups.change(screens.asMember('owner'), target.id, { componentIds: [id] });
    await components.change(screens.asMember('owner'), id, { name: 'Hooks', description: null });
    const other = await findComponentId(screens, 'Dashboard');
    await componentOrder.order(screens.asMember('owner'), null, [other]);
    await componentGroups.delete(screens.asMember('owner'), target.id);
    await components.archive(screens.asMember('owner'), id);

    const words = await readLog();
    expect(words).toContain('The owner archived Hooks');
    expect(words).toContain('The owner deleted the group Money What was deleted');
    expect(words).toContain('Components Hooks');
    expect(words).toContain(
      'changed the order of the components What stood there before Order Payments API, Dashboard, Money',
    );
    expect(words).toContain('changed the name of Hooks What stood there before Name Webhooks');
    expect(words).toContain('changed the components of the group Money');
    expect(words).not.toContain(id);
    expect(words).not.toContain(target.id);
  });

  it('tells downtime in the words of its buttons', async () => {
    const address = await planDowntime(screens);
    const { downtimes } = screens.content;
    await downtimes.change(screens.asMember('editor'), toId(address), {
      scheduledUntil: plannedStart + 2 * hourMs,
    });
    await downtimes.update(screens.asMember('editor'), toId(address), {
      state: IncidentState.cancelled,
    });
    const html = await screens.open('/log', MemberRole.viewer);
    const words = readWords(html);
    expect(words).toContain('The editor cancelled Database upgrade');
    expect(words).toContain(
      'changed the end of Database upgrade What stood there before End 10 Jan 2027, 23:00',
    );
    expect(words).toContain('The owner planned Database upgrade');
    expect(html).toContain(`href="${address}"`);
  });

  it('never shows a key, only what it is called', async () => {
    const { store } = screens.access.server;
    const keys = new ApiKeyService(store, {
      ...screens.access.parts,
      secretSource: new WebCryptoSecretSource(),
    });
    const secret = await keys.makeKey(screens.asMember('owner'), {
      ...{ name: 'Deploy script', scope: ApiKeyScope.write, lifetimeDays: 30 },
    });
    const [key] = await keys.listKeys();
    const { change } = screens.asMember('owner', ChangeActorKind.token);
    await screens.content.components.create(
      { seenRevision: null, change: { ...change, actor: { ...change.actor, id: key?.id ?? '' } } },
      { name: 'Search' },
    );

    const html = await screens.open('/log', MemberRole.viewer);
    expect(readWords(html)).toContain('The owner made the API key Deploy script');
    expect(readWords(html)).toContain('The API key Deploy script added Search');
    expect(html).not.toContain(secret ?? 'no key was made');
  });

  it('filters without a script', async () => {
    await screens.openIncident();
    const html = await screens.open('/log?about=components', MemberRole.viewer);
    const words = readWords(html.slice(html.indexOf('<main')));
    expect(html).toContain('<option value="components" selected>');
    expect(html).toContain('method="get" action="/log"');
    expect(words).toContain('added Webhooks');
    expect(words).not.toContain('Some card payments are failing');
    expect(await readLog('?about=people')).toContain('Nothing of this kind was changed yet.');
    expect(await readLog('?about=nonsense')).toContain('added Webhooks');
  });

  it('goes on to older changes, each once, also within one millisecond', async () => {
    for (let count = 1; count <= 60; count += 1) {
      await screens.content.components.create(screens.asMember('owner'), {
        name: `Part ${String(count)}.`,
      });
    }
    const first = await screens.open('/log?about=components', MemberRole.viewer);
    const older = /href="(\/log\?[^"]*after=[^"]+)"/.exec(first)?.[1]?.replaceAll('&amp;', '&');
    expect(older).toContain('about=components');
    const second = await screens.open(older ?? '', MemberRole.viewer);

    const names = [...`${first}${second}`.matchAll(/>(Part \d+\.)</g)].map(([, name]) => name);
    expect(names).toHaveLength(60);
    expect(new Set(names).size).toBe(60);
    expect(names[0]).toBe('Part 60.');
    expect(second).not.toContain('Older changes');
    expect(readWords(second)).toContain('Newest changes');
    expect(await readLog('?after=nonsense')).toContain('Part 60.');
  });
});
