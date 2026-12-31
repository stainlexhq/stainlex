import { ChangeActorKind } from '../../packages/status/src/enums/change-actor-kind.enum.js';
import { ComponentStatus } from '../../packages/status/src/enums/component-status.enum.js';
import { IncidentState } from '../../packages/status/src/enums/incident-state.enum.js';
import type { StatusAdminStage } from './status-admin-stage.ts';
import type { AdminVisitor } from './status-access-visitor.ts';

/** A screen of the admin in one state, and how a person comes there. */
export interface IAdminState {
  /** What it is, for the report. */
  readonly name: string;
  /** Goes there. */
  readonly visit: (visitor: AdminVisitor) => Promise<void>;
}

/** What the page has when somebody looks at the screens. */
export interface IAdminContent {
  /** The component most states are about. */
  readonly componentId: string;
  /** A group of components. */
  readonly groupId: string;
  /** An open incident with two updates. */
  readonly incidentId: string;
  /** The id of its first update. */
  readonly updateId: string;
  /** A draft of the monitor. */
  readonly draftId: string;
  /** Downtime that is planned. */
  readonly plannedId: string;
  /** Downtime that is running. */
  readonly runningId: string;
  /** A status page on the list. */
  readonly linkedPageId: string;
}

const hourMs = 3_600_000;

/** Fills the page of a stage: an open incident, a draft, an incident that is over, and downtime that runs and is planned. */
export async function fillAdmin({ screens }: StatusAdminStage): Promise<IAdminContent> {
  const { incidents, downtimes } = screens.content;
  const now = screens.access.clock.now().getTime();
  const [{ id: componentId }, { id: webhooksId }] = await Promise.all([
    screens.find('Refunds'),
    screens.find('Webhooks'),
  ]);
  const incidentId = await screens.openIncident(
    'Some card payments are failing',
    'Payments API',
    ComponentStatus.partialOutage,
  );
  await incidents.update(screens.asMember('editor'), incidentId, {
    ...{ state: IncidentState.identified, message: 'We found it, and **a fix** is on its way.' },
    components: [],
  });
  const incident = await incidents.read('page', incidentId);
  const { change } = screens.asMember('owner');
  const byMonitor = { ...change, actor: { kind: ChangeActorKind.monitor, id: null } };
  const draft = await incidents.open(
    { seenRevision: null, change: byMonitor },
    {
      ...{ state: IncidentState.draft, name: 'Problem with Webhooks' },
      message: 'We are looking into a problem with Webhooks.',
      components: [{ id: webhooksId, status: ComponentStatus.degradedPerformance }],
    },
  );
  await incidents.open(screens.asMember('owner'), {
    ...{ state: IncidentState.resolved, name: 'Reports were slow', message: 'It is over.' },
    ...{ startedAt: now - 30 * hourMs, displayAt: now - 29 * hourMs },
  });
  const [running, planned] = [
    await downtimes.open(screens.asMember('owner'), {
      ...{ name: 'Network work', message: 'We are doing planned work.' },
      ...{ scheduledFor: now + 1000, scheduledUntil: now + hourMs },
      componentIds: [webhooksId],
    }),
    await downtimes.open(screens.asMember('owner'), {
      ...{ name: 'Database upgrade', message: 'We are doing planned work.' },
      ...{
        scheduledFor: Date.parse('2027-01-10T22:00Z'),
        scheduledUntil: Date.parse('2027-01-10T23:00Z'),
      },
      componentIds: [componentId],
    }),
  ];
  const added = await screens.content.linkedPages.add(screens.asMember('owner'), [
    { name: 'Checkout', url: 'checkout.example.com', groupName: 'Take payments' },
    { name: 'Terminal', url: 'terminal.example.com', groupName: 'Take payments' },
    { name: 'Cloud', url: 'cloud.example.com', isRead: false },
  ]);
  return {
    ...{ componentId, incidentId, updateId: incident?.updates[0]?.id ?? '' },
    ...{ groupId: await screens.findGroupId('Payments'), draftId: draft.target.id },
    ...{ plannedId: planned.target.id, runningId: running.target.id },
    linkedPageId: added?.target.id ?? '',
  };
}

/** @returns a state that is a screen as it opens. */
export function plain(name: string, path: string): IAdminState {
  return { name, visit: (visitor): Promise<void> => visitor.open(path) };
}

/** @returns a screen with one of its questions open, such as before something is deleted. */
function asked(name: string, path: string): IAdminState {
  return {
    name: `${name}, open confirm`,
    visit: async (visitor): Promise<void> => {
      await visitor.open(path);
      await visitor.unfold('.confirm');
      await visitor.requireSight('.confirm form');
    },
  };
}

/** @returns the screens as they open. */
function listPlainScreens(content: IAdminContent): IAdminState[] {
  const { componentId, groupId, incidentId, updateId, draftId, plannedId, runningId } = content;
  const incident = `/incidents/${incidentId}`;
  return [
    plain('Home, with trouble', '/'),
    plain('Incidents', '/incidents'),
    plain('Incidents, nothing found', '/incidents?find=nothing'),
    plain('Report a problem', '/incidents/new'),
    plain('Incident', incident),
    asked('Incident', incident),
    plain('Incident, its details', `${incident}?edit=details`),
    plain('Incident, an update', `${incident}?edit=${updateId}`),
    plain('Draft', `/incidents/${draftId}`),
    plain('Draft, its text', `/incidents/${draftId}?edit=draft`),
    plain('Downtime', '/downtime'),
    plain('Schedule downtime', '/downtime/new'),
    asked('Planned downtime', `/downtime/${plannedId}`),
    plain('Planned downtime, its details', `/downtime/${plannedId}?edit=details`),
    asked('Running downtime', `/downtime/${runningId}`),
    plain('Components', '/components'),
    plain('Order of components', '/components?view=order'),
    plain('Status hub', '/status-hub'),
    plain('Order of the status hub', '/status-hub?view=order'),
    asked('Component', `/components/${componentId}`),
    asked('Group', `/components/groups/${groupId}`),
    asked('Status hub, one page', `/status-hub/${content.linkedPageId}`),
    plain('People and keys', '/people'),
    plain('Person', '/people?person=editor'),
    plain('Your account', '/me'),
    plain('Look and settings', '/settings'),
    plain('Import', '/import'),
    plain('Change log', '/log'),
    plain('Nothing here', '/nothing-here'),
  ];
}

/** @returns the forms with something wrong in them, or something to ask. */
function listFaultyForms({ incidentId, plannedId, componentId }: IAdminContent): IAdminState[] {
  const downtime = 'form[data-downtime] .form-send .button';
  const fail = (
    name: string,
    path: string,
    button: string,
    values: Readonly<Record<string, string>>,
  ): IAdminState => ({
    name: `${name}, with errors`,
    visit: async (visitor): Promise<void> => {
      await visitor.open(path);
      await visitor.submit(button, values);
      await visitor.requireSight('.field-error');
    },
  });
  return [
    fail('Report a problem', '/incidents/new', 'form[data-incident] .form-send .button', {
      name: '',
      message: '',
    }),
    fail(
      'Incident, its details',
      `/incidents/${incidentId}?edit=details`,
      'form[data-incident] .form-send button',
      {
        name: '',
        startDate: 'next week',
      },
    ),
    fail('Incident, deleting', `/incidents/${incidentId}`, '.confirm form button', {
      typedName: 'Something',
    }),
    fail('Schedule downtime', '/downtime/new', downtime, {
      ...{ name: '', startDate: 'next week', startTime: '25:00' },
    }),
    fail('Schedule downtime, no component', '/downtime/new', downtime, {
      ...{ name: 'Upgrade', startDate: '10 Jan 2027', startTime: '22:00' },
    }),
    fail('Schedule downtime, a day with two readings', '/downtime/new', downtime, {
      ...{ name: 'Upgrade', startDate: '10/01/2027', startTime: '22:00' },
    }),
    fail(
      'Planned downtime, its details',
      `/downtime/${plannedId}?edit=details`,
      `${downtime}:not(.button-quiet)`,
      {
        startTime: '25:00',
      },
    ),
    fail('Component', `/components/${componentId}`, 'form:has(#name) .form-send .button', {
      name: ' ',
    }),
    fail('Components, adding one', '/components', 'form:has([value="addComponent"]) .button', {
      name: ' ',
    }),
    fail('Status hub, no address', '/status-hub', 'form:has([value="lookUp"]) .button', {
      addresses: ' ',
    }),
    fail('People, adding one', '/people', 'form:has([value="add"]) .button', {
      ...{ name: ' ', email: 'ines' },
    }),
    fail('Your account', '/me', '.name-form .button', { name: ' ' }),
    fail('Look and settings', '/settings', 'form:has([name="linkUrl"]) .form-send .button', {
      ...{ accentColour: 'red', linkLabel: 'Help', linkUrl: 'javascript:alert(1)' },
    }),
  ];
}

/** @returns the states after somebody else was faster, after an act, and with what the script shows. */
function listOtherStates(
  { screens }: StatusAdminStage,
  { incidentId, componentId, plannedId }: IAdminContent,
): IAdminState[] {
  const updateButton = 'form:has([value="update"]) .form-send .button';
  return [
    {
      name: 'Incident, somebody else was faster',
      visit: async (visitor): Promise<void> => {
        await visitor.open(`/incidents/${incidentId}`);
        await screens.content.incidents.update(screens.asMember('editor'), incidentId, {
          ...{ state: IncidentState.monitoring, message: 'Theirs, posted first.', components: [] },
        });
        await visitor.submit(updateButton, { message: 'Mine' });
        await visitor.requireSight('.message-ask');
      },
    },
    {
      name: 'Component, somebody else was faster',
      visit: async (visitor): Promise<void> => {
        await visitor.open(`/components/${componentId}`);
        await screens.content.components.change(screens.asMember('editor'), componentId, {
          description: `Theirs at ${String(screens.access.clock.now().getTime())}`,
        });
        await visitor.submit('form:has(#name) .form-send .button', { description: 'Mine' });
        await visitor.requireSight('.message-ask');
      },
    },
    {
      name: 'Downtime, somebody else was faster',
      visit: async (visitor): Promise<void> => {
        await visitor.open(`/downtime/${plannedId}?edit=details`);
        await screens.content.downtimes.change(screens.asMember('editor'), plannedId, {
          name: 'Database upgrade, theirs',
        });
        await visitor.submit('form[data-downtime] .form-send .button:not(.button-quiet)', {
          name: 'Mine',
        });
        await visitor.requireSight('.message-ask');
      },
    },
    {
      name: 'Components, after a status was set',
      visit: async (visitor): Promise<void> => {
        await visitor.open('/components');
        await visitor.submit(`button[value="${componentId}"]`, {
          [`status-${componentId}`]: 'degraded_performance',
        });
      },
    },
    {
      name: 'Status hub, what was found',
      visit: async (visitor): Promise<void> => {
        await visitor.open('/status-hub');
        await visitor.submit('form:has([value="lookUp"]) .button', {
          addresses: 'wallets.example.com\nadmin.example.com',
        });
        await visitor.requireSight('.found-row');
      },
    },
    {
      name: 'People, a new key',
      visit: async (visitor): Promise<void> => {
        await visitor.open('/people');
        await visitor.submit('form:has([value="makeKey"]) .button', { keyName: 'Deploy script' });
      },
    },
    asked('People, ending a key', '/people'),
    {
      name: 'Look and settings, the preview and the own CSS',
      visit: async (visitor): Promise<void> => {
        await visitor.open('/settings');
        await visitor.submit('[name="showPreview"]', {
          headline: 'Hello',
          customCss: 'h1 { color: red; }',
        });
        await visitor.unfold('main details');
      },
    },
    {
      name: 'Schedule downtime, everything open',
      visit: async (visitor): Promise<void> => {
        await visitor.open('/downtime/new');
        await visitor.unfold('main details');
        await visitor.fill('form[data-downtime] .button', {
          ...{
            name: 'Upgrade',
            part: true,
            startDate: 'today',
            startTime: '00:01',
            length: '1 hour',
          },
        });
      },
    },
    {
      name: 'Menu open',
      visit: async (visitor): Promise<void> => {
        await visitor.open('/incidents');
        await visitor.browser.evaluate(
          "document.querySelector('.admin-menu-button').checkVisibility() && document.querySelector('#menu').showPopover({ source: document.querySelector('.admin-menu-button') })",
        );
      },
    },
  ];
}

/**
 * Lists the screens for somebody who is signed in, each in the states that matter.
 *
 * @param stage - the admin.
 * @param content - what `fillAdmin` made.
 * @returns the states. The later ones change the page, so take them in this order.
 */
export function listAdminStates(stage: StatusAdminStage, content: IAdminContent): IAdminState[] {
  return [
    ...listPlainScreens(content),
    ...listFaultyForms(content),
    ...listOtherStates(stage, content),
  ];
}
