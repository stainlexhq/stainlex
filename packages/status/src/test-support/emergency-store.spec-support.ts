import { siteModelVersion } from '../constants/site-model-version.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { OverallStatus } from '../enums/overall-status.enum.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { EmergencyPublishService } from '../services/emergency-publish.service.js';
import { PublishDeleteService } from '../services/publish-delete.service.js';
import { PublishEditionService } from '../services/publish-edition.service.js';
import { resolvePublishHeaders } from '../services/publish-headers.function.js';
import { PublishManifestService } from '../services/publish-manifest.service.js';
import { PublishNumberService } from '../services/publish-number.service.js';
import { PublishPlanService } from '../services/publish-plan.service.js';
import { PublishWriteService } from '../services/publish-write.service.js';
import { StoreSweepService } from '../services/store-sweep.service.js';
import { createEmergencyPublisher } from '../status-emergency.module.js';
import { emergencyValidators } from './emergency-page.spec-support.js';
import { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import {
  createRealDocumentSource,
  readManifest,
  requireText,
  toBody,
} from './publish-pass-fixture.spec-support.js';
import {
  claim,
  createComponent,
  createDowntime,
  createEvent,
  createUpdate,
} from './site-model-parts.spec-support.js';
import { CountingRandom, SettableClock } from './status-store-fixture.spec-support.js';

/** When the admin of the tests published last. */
export const adminTime = '2026-12-29T14:44:00.000Z';
const outageTime = '2026-12-29T14:12:00.000Z';
const { operational, partialOutage } = ComponentStatus;

/** The page before the admin broke: a component fails, and an upgrade is planned for the evening. */
export function createBrokenDayModel(): ISiteModel {
  return {
    ...{ schemaVersion: siteModelVersion, serial: 1, changedAtMs: Date.parse(adminTime) },
    days: { firstDay: '2026-10-01', lastDay: '2026-12-29' },
    overallStatus: OverallStatus.minorServiceOutage,
    page: {
      ...{ id: 'larkmoorpage', name: 'Larkmoor', url: 'https://status.example.com' },
      ...{ timeZone: 'Etc/UTC', headline: null, description: null, links: [] },
      ...{ theme: PageTheme.dark, accentColour: null, logoKey: null, faviconKey: null },
      ...{ darkLogoKey: null, isNameInLogo: false, isPoweredByHidden: false },
      ...{ customCss: null, customHeaderHtml: null, customFooterHtml: null },
      isHiddenFromSearch: false,
      linkedPagesTitle: null,
    },
    groups: [],
    components: [
      createShownComponent('paymentsapi1', 'Payments API', partialOutage),
      createShownComponent('webhooks0001', 'Webhooks', operational),
    ],
    events: [
      createDowntime(
        'upgrade00001',
        'Database upgrade',
        ['2026-12-29T22:00:00.000Z', '2026-12-29T23:00:00.000Z'],
        {
          components: [claim('webhooks0001', 'Webhooks', ComponentStatus.underMaintenance)],
          updates: [
            createUpdate('update000002', PublicEventState.scheduled, outageTime, 'Planned work.'),
          ],
        },
      ),
      createEvent('outage000001', 'Card payments fail', outageTime, {
        components: [claim('paymentsapi1', 'Payments API', partialOutage)],
        updates: [
          {
            ...createUpdate(
              ...(['update000001', PublicEventState.investigating] as const),
              ...([outageTime, 'We are looking into it.'] as const),
            ),
            components: [
              {
                ...{ componentId: 'paymentsapi1', name: 'Payments API' },
                ...{ oldStatus: operational, newStatus: partialOutage },
              },
            ],
          },
        ],
      }),
    ],
    linkedPages: [],
    emergencyIds: [],
  };
}

/** @returns a component that worked until the outage began. */
function createShownComponent(
  id: string,
  name: string,
  shownStatus: ComponentStatus,
): ISiteComponent {
  const startedAtMs = Date.parse('2026-01-01T00:00:00.000Z');
  const outageAtMs = Date.parse(outageTime);
  const spans =
    shownStatus === operational
      ? [{ status: operational, startedAtMs, endedAtMs: null }]
      : [
          { status: operational, startedAtMs, endedAtMs: outageAtMs },
          { status: shownStatus, startedAtMs: outageAtMs, endedAtMs: null },
        ];
  return createComponent(id, name, {
    ...{ shownStatus, createdAtMs: Date.parse('2026-11-01T00:00:00.000Z') },
    uptime: { uptimePercent: 100, runs: [], spans, importedDays: [] },
  });
}

/** What an admin publishes with. */
interface IAdminServices {
  manifests: PublishManifestService;
  plans: PublishPlanService;
  writes: PublishWriteService;
}

/** A public store with a published page and no admin behind it. */
export class EmergencyStore {
  readonly clock = new SettableClock();

  readonly target = new InMemoryPublishTarget(this.clock);

  private constructor() {
    this.clock.nowMs = Date.parse(adminTime);
  }

  /** Publishes a page as an admin did that is gone since a minute. */
  static async open(model = createBrokenDayModel()): Promise<EmergencyStore> {
    const store = new EmergencyStore();
    const { clock, target } = store;
    const manifests = new PublishManifestService(target, clock);
    const writes = new PublishWriteService(target);
    const plans = new PublishPlanService(createRealDocumentSource(), '9.9.9');
    const deletes = new PublishDeleteService(target, clock, new StoreSweepService(clock));
    const numbers = new PublishNumberService(target, clock);
    const services = { plans, writes, deletes, manifests, numbers };
    await publishAsAdmin(new PublishEditionService(services), services, model);
    clock.nowMs += 60_000;
    return store;
  }

  /** @returns the writer of one command; each person has another seed, and so other ids. */
  createPublisher(seed = 1, target: IPublishTarget = this.target): EmergencyPublishService {
    return createEmergencyPublisher(
      {
        ...{ target, validators: emergencyValidators },
        settings: {
          generator: '9.9.9',
          commandArguments: ['status', 'incident', 'open', 'Card payments fail'],
          publishArguments: ['status', 'publish', '--without-admin'],
        },
      },
      createRealDocumentSource(),
      { clock: this.clock, random: new CountingRandom(seed * 31) },
    );
  }

  /** Reads the model that is live. */
  async readModel(): Promise<ISiteModel> {
    const { site } = await readManifest(this.target);
    return JSON.parse(await requireText(this.target, `site/${site}.json`)) as ISiteModel;
  }

  /** Reads one event of the live page. */
  async requireEvent(id: string | null): Promise<ISiteEvent> {
    const event = (await this.readModel()).events.find((one) => one.id === id);
    if (event === undefined) throw new Error(`The page has no ${String(id)}.`);
    return event;
  }

  /** Puts a file into the store, as a command that died right after it. */
  async putFile(file: EmergencyFile | string, id: string): Promise<void> {
    const text = typeof file === 'string' ? file : JSON.stringify(file);
    const key = `emergency/${id}.json`;
    await this.target.write(key, toBody(text), resolvePublishHeaders(key));
  }
}

/** Publishes a model as the admin's pass does. */
async function publishAsAdmin(
  editions: PublishEditionService,
  { manifests, plans, writes }: IAdminServices,
  model: ISiteModel,
): Promise<void> {
  const start = {
    ...{ state: await manifests.readState(), listing: await writes.listStore() },
    ...{ lastSerial: 0, endedSerials: [] },
  };
  const ownSerials = new Set<number>();
  const { serial } = await editions.claimNumber(start, ownSerials);
  const published = { ...model, serial };
  const plan = await plans.drawPlan(published, {
    files: [],
    keptFiles: {},
    isChanged: false,
    isTextWithdrawn: false,
  });
  const edition = {
    writer: 'admin',
    generator: '9.9.9',
    adminChangeMark: 'lastchange01',
  } as const;
  await editions.writeEdition(start, plan, { ...edition, model: published });
  await editions.announceEdition(serial, 'admin', start, ownSerials);
}
