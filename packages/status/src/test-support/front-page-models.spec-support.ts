import { siteModelVersion } from '../constants/site-model-version.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { OverallStatus } from '../enums/overall-status.enum.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import {
  claim,
  createComponent,
  createDowntime,
  createEvent,
  createRun,
  createUpdate,
  createUptime,
} from './site-model-parts.spec-support.js';

/** The files a drawn page names in tests. */
export const exampleAssets = {
  styleKey: 'assets/0a.css',
  customStyleKey: null,
  iconKey: 'assets/0b.svg',
  scriptKey: 'assets/0c.js',
};

const partial = ComponentStatus.partialOutage;
const degraded = ComponentStatus.degradedPerformance;

/** The seven parts of the mockups, on 29 December 2026. */
function createComponents(): ISiteComponent[] {
  const payments = { groupId: 'payments' };
  const account = { groupId: 'account' };
  const connections = { groupId: 'connections' };
  return [
    createComponent('payments-api', 'Payments API', {
      ...payments,
      description: 'Take and look up card payments',
    }),
    createComponent('checkout', 'Checkout page', {
      ...payments,
      description: 'The hosted page where people pay',
    }),
    createComponent('refunds', 'Refunds', {
      ...payments,
      uptime: createUptime(99.96, [createRun('2026-10-14', ComponentStatus.majorOutage)]),
    }),
    createComponent('dashboard', 'Dashboard', account),
    createComponent('reports', 'Reports', {
      ...account,
      description: 'Daily and monthly files',
      uptime: createUptime(100, [createRun('2026-12-22', degraded)]),
    }),
    createComponent('webhooks', 'Webhooks', {
      ...connections,
      description: 'Messages we send to your server',
      uptime: createUptime(99.98, [createRun('2026-10-03', partial)]),
    }),
    createComponent('sandbox', 'Sandbox', {
      ...connections,
      description: 'For testing. No real money',
      uptime: createUptime(100, [createRun('2026-10-01', null, 31)]),
    }),
  ];
}

/** The past and planned events of the mockups. */
function createCalmEvents(): ISiteEvent[] {
  const resolved = PublicEventState.resolved;
  return [
    createDowntime('upgrade', 'Database upgrade', ['2027-01-10T22:00Z', '2027-01-10T23:00Z']),
    createEvent('slow-reports', 'Reports are slow to load', '2026-12-22T15:05Z', {
      state: resolved,
      resolvedAtMs: Date.parse('2026-12-22T16:40Z'),
      components: [claim('reports', 'Reports', degraded)],
      updates: [
        createUpdate(
          'u-reports',
          resolved,
          '2026-12-22T16:40Z',
          'Daily reports took up to a minute to open, from 10:05 to 11:40. A search index was rebuilt and the times are back to normal.',
        ),
      ],
    }),
    createDowntime(
      'certificate',
      'Certificate renewal on the checkout page',
      ['2026-12-17T11:00Z', '2026-12-17T11:20Z'],
      {
        state: PublicEventState.completed,
        resolvedAtMs: Date.parse('2026-12-17T11:20Z'),
        updates: [
          createUpdate(
            'u-certificate',
            PublicEventState.completed,
            '2026-12-17T11:20Z',
            'The checkout page stayed up.',
          ),
        ],
      },
    ),
    createEvent('refunds-down', 'Refunds are failing', '2026-10-14T13:00Z', {
      state: resolved,
      resolvedAtMs: Date.parse('2026-10-14T14:00Z'),
      components: [claim('refunds', 'Refunds', ComponentStatus.majorOutage)],
    }),
    createEvent('late-webhooks', 'Webhooks arrive late', '2026-10-03T13:00Z', {
      state: resolved,
      resolvedAtMs: Date.parse('2026-10-03T14:00Z'),
      components: [claim('webhooks', 'Webhooks', partial)],
    }),
  ];
}

/** @returns the page of the mockup "A good day". */
export function createGoodDayModel(): ISiteModel {
  return {
    schemaVersion: siteModelVersion,
    serial: 41,
    changedAtMs: Date.parse('2026-12-29T13:02Z'),
    days: { firstDay: '2026-10-01', lastDay: '2026-12-29' },
    overallStatus: OverallStatus.allSystemsOperational,
    page: {
      id: 'larkmoorpage',
      name: 'Larkmoor',
      url: 'https://status.larkmoor.example',
      timeZone: 'America/New_York',
      headline: null,
      description: null,
      links: [
        { label: 'larkmoor.example', url: 'https://larkmoor.example' },
        { label: 'Contact support', url: 'mailto:support@larkmoor.example' },
        { label: 'Privacy', url: 'https://larkmoor.example/privacy' },
      ],
      theme: PageTheme.dark,
      accentColour: null,
      logoKey: null,
      darkLogoKey: null,
      isNameInLogo: false,
      isPoweredByHidden: false,
      faviconKey: null,
      isHiddenFromSearch: false,
      customCss: null,
      customHeaderHtml: null,
      customFooterHtml: null,
      linkedPagesTitle: null,
    },
    groups: ['Payments', 'Your account', 'Connections'].map((name, position) => ({
      id: ['payments', 'account', 'connections'][position] ?? '',
      name,
      description: null,
      position,
      createdAtMs: 0,
      updatedAtMs: 0,
    })),
    components: createComponents(),
    events: createCalmEvents(),
    linkedPages: [],
    emergencyIds: [],
  };
}

/** @returns the model with the shown status and the newest day of some parts changed. */
function withStatuses(
  model: ISiteModel,
  statuses: ReadonlyMap<string, readonly [ComponentStatus, number]>,
): ISiteModel {
  const components = model.components.map((component) => {
    const [shownStatus, percent] = statuses.get(component.id) ?? [];
    if (shownStatus === undefined || percent === undefined) return component;
    const runs = [...(component.uptime?.runs ?? []), createRun(model.days.lastDay, shownStatus)];
    return { ...component, shownStatus, uptime: createUptime(percent, runs) };
  });
  return { ...model, components };
}

/** @returns the page of the mockup "During an incident". */
export function createIncidentModel(): ISiteModel {
  const { identified, investigating } = PublicEventState;
  const [first, second] = [
    createUpdate(
      'u-2',
      identified,
      '2026-12-29T14:26Z',
      'About one payment in five ends with a timeout. A database server stopped answering.\n\n' +
        'Payments that failed were not charged. You can send them again.',
    ),
    createUpdate(
      'u-1',
      investigating,
      '2026-12-29T14:17Z',
      'We are looking into a problem with Payments API.',
    ),
  ];
  const incident = createEvent(
    'card-payments',
    'Some card payments are failing',
    '2026-12-29T14:12Z',
    {
      state: identified,
      components: [
        claim('payments-api', 'Payments API', partial),
        claim('webhooks', 'Webhooks', degraded),
      ],
      updates: [
        createUpdate(
          'u-3',
          identified,
          '2026-12-29T14:41Z',
          'We are moving payments to a second server. Webhooks arrive up to ten minutes late, and none are lost.',
        ),
        { ...first, editedAtMs: Date.parse('2026-12-29T14:30Z') },
        second,
      ],
    },
  );
  const calm = createGoodDayModel();
  const model = withStatuses(
    calm,
    new Map([
      ['payments-api', [partial, 99.99]],
      ['webhooks', [degraded, 99.98]],
    ]),
  );
  return {
    ...model,
    serial: 44,
    changedAtMs: Date.parse('2026-12-29T14:41Z'),
    overallStatus: OverallStatus.minorServiceOutage,
    events: [incident, ...calm.events],
  };
}

/** What happens on 10 January 2027: work that runs, work that is near, and an incident that is over. */
function createDowntimeEvents(): ISiteEvent[] {
  const { inProgress, scheduled } = PublicEventState;
  const maintenance = ComponentStatus.underMaintenance;
  return [
    createDowntime(
      'webhook-address',
      'New address for webhooks',
      ['2027-01-13T10:00Z', '2027-01-13T10:30Z'],
      {
        components: [claim('webhooks', 'Webhooks', maintenance)],
        updates: [
          createUpdate(
            'u-address',
            scheduled,
            '2027-01-08T16:02Z',
            'Webhooks will come from a new IP address. If your firewall has a list, add the new address before Wednesday. Messages sent during the work arrive after it.',
          ),
        ],
      },
    ),
    createDowntime('upgrade', 'Database upgrade', ['2027-01-10T22:00Z', '2027-01-10T23:00Z'], {
      state: inProgress,
      components: [claim('payments-api', 'Payments API', maintenance)],
      updates: [
        createUpdate('u-begun', inProgress, '2027-01-10T22:00Z', 'The planned work has started.'),
        createUpdate(
          'u-planned',
          scheduled,
          '2026-12-29T14:20Z',
          'We are doing planned work on Payments API, which may be unavailable during this time.',
        ),
      ],
    }),
    createEvent('card-payments', 'Some card payments are failing', '2026-12-29T14:12Z', {
      state: PublicEventState.resolved,
      resolvedAtMs: Date.parse('2026-12-29T15:05Z'),
      components: [
        claim('payments-api', 'Payments API', partial),
        claim('webhooks', 'Webhooks', degraded),
      ],
      updates: [
        createUpdate(
          'u-over',
          PublicEventState.resolved,
          '2026-12-29T15:05Z',
          'About one payment in five ended with a timeout, from 09:12 to 10:05. Failed payments were not charged.',
        ),
      ],
    }),
  ];
}

/** @returns the page of the mockup "Planned maintenance", on 10 January 2027. */
export function createDowntimeModel(): ISiteModel {
  const maintenance = ComponentStatus.underMaintenance;
  const calm = createGoodDayModel();
  const runsById = new Map([
    ['payments-api', createUptime(99.99, [createRun('2026-12-29', partial)])],
    ['webhooks', createUptime(100, [createRun('2026-12-29', degraded)])],
    ['sandbox', createUptime(100, [createRun('2026-10-13', null, 19)])],
  ]);
  return {
    ...calm,
    serial: 58,
    changedAtMs: Date.parse('2027-01-10T22:00Z'),
    days: { firstDay: '2026-10-13', lastDay: '2027-01-10' },
    overallStatus: OverallStatus.serviceUnderMaintenance,
    components: calm.components.map((component) => ({
      ...component,
      uptime: runsById.get(component.id) ?? component.uptime,
      shownStatus: component.id === 'payments-api' ? maintenance : component.shownStatus,
    })),
    events: [...createDowntimeEvents(), ...calm.events.slice(1)],
  };
}
