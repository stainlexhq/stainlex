import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import { OverallStatus } from '../enums/overall-status.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { createGoodDayModel } from './front-page-models.spec-support.js';
import {
  createDowntime,
  createEvent,
  createLinkedPage,
  createUpdate,
} from './site-model-parts.spec-support.js';

/** What a line of the approved mock-ups shows instead of "Operational", by the name of its product. */
type ShownByName = Readonly<Record<string, Partial<ISiteLinkedPage>>>;

const { degraded, majorOutage, operational, partialOutage, underMaintenance, unknown } =
  LinkedPageState;

/** How many logos the mock-ups have; a longer list begins again with the first. */
const logoCount = 24;

/** The products of Larkmoor by their groups. */
const larkmoorGroups = {
  'Take payments': [
    ...['Checkout', 'Terminal', 'Payment links', 'Subscriptions', 'Fraud checks', 'Wallets'],
  ],
  'Move money': ['Payouts', 'Ledger', 'Transfers', 'Currency', 'Statements'],
  'Run your business': ['Invoices', 'Tax', 'Reports', 'Payroll', 'Capital', 'Cards'],
  'Everything else': ['Identity', 'Developers', 'Sandbox', 'Dashboard', 'Partners', 'Support'],
};

/** The products of Haverstock by their groups. */
const haverstockGroups = {
  Payments: [
    ...['Pay Europe', 'Pay North America', 'Pay Asia', 'Terminal', 'Checkout', 'Wallets'],
    ...['Subscriptions', 'Fraud checks'],
  ],
  Banking: ['Accounts', 'Cards', 'Transfers', 'Currency', 'Lending', 'Statements'],
  Insurance: ['Cover', 'Claims', 'Broker desk', 'Quotes', 'Documents'],
  Shops: ['Storefront', 'Orders', 'Stock', 'Delivery', 'Returns', 'Loyalty', 'Gift cards'],
  Developers: [
    ...['API gateway', 'Webhooks', 'Sandbox', 'Reference', 'Command line', 'Status feed'],
    'Partner network',
  ],
  Company: [
    ...['Sign-in', 'Support desk', 'Payroll', 'Careers', 'Press room', 'Website', 'Investors'],
  ],
};

/** @returns a moment of 30 December 2026, the day of the mock-ups, in London. */
export function toHubMoment(clock: string): number {
  return Date.parse(`2026-12-30T${clock}Z`);
}

/** @returns the lines of a company's products, all well but for the ones that are named. */
function createLines(
  company: string,
  groups: Readonly<Record<string, readonly string[]>>,
  shownByName: ShownByName,
): ISiteLinkedPage[] {
  const products = Object.entries(groups).flatMap(([groupName, names]) =>
    names.map((name) => ({ groupName, name })),
  );
  return products.map(({ groupName, name }, position) => {
    const id = `${company}-${name}`.toLowerCase().replaceAll(' ', '-');
    return createLinkedPage(id, {
      ...{ name: `${company} ${name}`, url: `https://${id}.example.com`, groupName, position },
      logoKey: `assets/${String((position % logoCount) + 1)}.svg`,
      ...shownByName[name],
    });
  });
}

/** @returns the one thing the mock-ups have in the past 14 days: work on the page's own list. */
function createMove(name: string): ISiteEvent {
  const { completed } = PublicEventState;
  const text = `The status page of ${name} moved. Old links lead to the new one.`;
  return createDowntime(
    'new-address',
    `New address for the status of ${name}`,
    ['2026-12-18T06:00Z', '2026-12-18T06:20Z'],
    {
      state: completed,
      resolvedAtMs: Date.parse('2026-12-18T06:20Z'),
      updates: [createUpdate('u-moved', completed, '2026-12-18T06:20Z', text)],
    },
  );
}

/**
 * @param linkedPages - its lines.
 * @returns a page that has only a list of other status pages.
 */
export function createHubModel(linkedPages: ISiteLinkedPage[]): ISiteModel {
  const calm = createGoodDayModel();
  return {
    ...calm,
    changedAtMs: toHubMoment('14:21'),
    days: { firstDay: '2026-10-02', lastDay: '2026-12-30' },
    page: { ...calm.page, timeZone: 'Europe/London', linkedPagesTitle: 'Products' },
    ...{ groups: [], components: [], events: [createMove('Payouts')], linkedPages },
  };
}

/** @returns the page of `hub-ok.html`, with other states where they are named. */
function createLarkmoorHub(shownByName: ShownByName = {}): ISiteModel {
  return createHubModel(createLines('Larkmoor', larkmoorGroups, shownByName));
}

/** A line that stopped answering at 14:02 and was well before. */
const silentTerminal = {
  Terminal: { state: unknown, sinceMs: toHubMoment('14:02'), stateBefore: operational },
};

/** @returns the page of `hub-trouble.html`. */
function createTroubleHub(): ISiteModel {
  return {
    ...createLarkmoorHub({
      ...silentTerminal,
      Payouts: { state: partialOutage, sinceMs: toHubMoment('13:48') },
      Ledger: { state: degraded, sinceMs: toHubMoment('14:05') },
    }),
    overallStatus: OverallStatus.minorServiceOutage,
  };
}

/** @returns the page of `hub-by-hand.html`: a command wrote it, since the admin that reads the pages is down. */
function createHubByHand(): ISiteModel {
  const calm = createLarkmoorHub();
  const { identified } = PublicEventState;
  const incident = createEvent('own-trouble', 'Our status system is down', '2026-12-30T14:05Z', {
    state: identified,
    updates: [
      createUpdate(
        'u-own',
        identified,
        '2026-12-30T14:20Z',
        'The server that reads the pages of our products has stopped. The products are not affected by this. Open the page of a product to see how it is.',
      ),
    ],
  });
  return {
    ...calm,
    overallStatus: OverallStatus.degradedSystemService,
    events: [incident, ...calm.events],
    linkedPages: calm.linkedPages.map((line) => ({
      ...line,
      ...{ state: unknown, sinceMs: toHubMoment('14:04'), stateBefore: operational },
    })),
  };
}

/** @returns the page of `hub-many.html`, whose list is so long that its groups start closed. */
function createLongHub(): ISiteModel {
  const hub = createHubModel(
    createLines('Haverstock', haverstockGroups, {
      Claims: { state: majorOutage, sinceMs: toHubMoment('11:26') },
      Delivery: { state: degraded, sinceMs: toHubMoment('13:10') },
      Webhooks: { state: underMaintenance, sinceMs: toHubMoment('14:00') },
      Investors: { state: null, sinceMs: null },
    }),
  );
  const links = hub.page.links.map((link) => ({
    label: link.label.replace('larkmoor', 'haverstock'),
    url: link.url.replace('larkmoor', 'haverstock'),
  }));
  return {
    ...hub,
    overallStatus: OverallStatus.partialSystemOutage,
    page: { ...hub.page, name: 'Haverstock', links, linkedPagesTitle: 'Our 40 services' },
    events: [createMove('Claims')],
  };
}

/** @returns the page of `page-suppliers.html`: components of its own, and the services it depends on. */
function createSupplierPage(): ISiteModel {
  const calm = createGoodDayModel();
  const createSupplier = (
    id: string,
    name: string,
    logo: number,
    shown: Partial<ISiteLinkedPage> = {},
  ): ISiteLinkedPage =>
    createLinkedPage(id, { name, logoKey: `assets/${String(logo)}.svg`, ...shown });
  return {
    ...calm,
    page: { ...calm.page, linkedPagesTitle: 'Services we depend on' },
    linkedPages: [
      createSupplier('coastline', 'Coastline Mail', 6, {
        state: partialOutage,
        sinceMs: Date.parse('2026-12-29T12:52Z'),
      }),
      createSupplier('mapwright', 'Mapwright', 7),
      createSupplier('tidewater', 'Tidewater Cloud', 8, { state: null, sinceMs: null }),
    ],
  };
}

/** The pages of the approved mock-ups of the hub (`notes/status-hub-2026-12-30`), by the names of their files. */
export const hubModels = {
  'hub-ok': (): ISiteModel => createLarkmoorHub(),
  'hub-trouble': createTroubleHub,
  'hub-unknown': (): ISiteModel => ({
    ...createLarkmoorHub(silentTerminal),
    overallStatus: OverallStatus.partiallyDegradedService,
  }),
  'hub-by-hand': createHubByHand,
  'hub-many': createLongHub,
  'page-suppliers': createSupplierPage,
} satisfies Record<string, () => ISiteModel>;
