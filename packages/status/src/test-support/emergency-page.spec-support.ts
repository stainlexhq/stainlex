import { DomainException } from '@stainlex/diagnostics';
import { Ajv } from 'ajv';

import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { EmergencyAction } from '../enums/emergency-action.enum.js';
import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { emergencyFileSchema } from '../schemas/emergency-file.schema.js';
import { siteModelSchema } from '../schemas/site-model.schema.js';
import {
  isDowntimeAction,
  isOpeningAction,
  readFileTime,
  toChangedWindow,
  toDowntimeOpening,
  toEmergencyUpdate,
  toIncidentOpening,
} from '../services/emergency-fields.function.js';
import { LinkedPageStateService } from '../services/linked-page-state.service.js';
import { LocalTimeService } from '../services/local-time.service.js';
import { OverallStatusService } from '../services/overall-status.service.js';
import { SchemaStepService } from '../services/schema-step.service.js';
import { SiteContentService } from '../services/site-content.service.js';
import { SiteFiguresService } from '../services/site-figures.service.js';
import { SiteModelMapperService } from '../services/site-model-mapper.service.js';
import { SiteRowsService } from '../services/site-rows.service.js';
import { UptimeService } from '../services/uptime.service.js';
import { UptimeDayService } from '../services/uptime-day.service.js';
import { createStatusContentServices } from '../status-content.module.js';
import { createStatusStore } from '../status-store.module.js';
import {
  CountingRandom,
  describeChange,
  insertPage,
  SettableClock,
} from './status-store-fixture.spec-support.js';

/** The compiled schemas, as the command line compiles them. */
export const emergencyValidators = {
  siteModel: new Ajv().compile<ISiteModel>(siteModelSchema),
  emergencyFile: new Ajv().compile<EmergencyFile>(emergencyFileSchema),
};

/** A page with its admin, whose clock the test moves. */
export interface IAdminPage {
  database: IStatusDatabase;
  store: IStatusStore;
  services: IStatusContentServices;
  clock: SettableClock;
}

/** The components of the page, in its order. The uptime of the last one is not shown. */
export const pageComponentIds = ['paymentsapi1', 'webhooks0001', 'sandbox00001'] as const;

/** Opens a page with three components that work. */
export async function openAdminPage(database: IStatusDatabase): Promise<IAdminPage> {
  const clock = new SettableClock();
  const random = new CountingRandom(7);
  await new SchemaStepService(database, clock).applyPendingSteps();
  const store = createStatusStore(database, { clock, random });
  const statements = [
    insertPage(),
    ...pageComponentIds.flatMap((id, position) => [
      {
        sql: `INSERT INTO component (id, pageId, name, position, createdAt, updatedAt, isUptimeShown)
  VALUES (?1, 'page', ?1, ?2, ?3, ?3, ?4)`,
        values: [id, position, clock.nowMs, position < 2 ? 1 : 0],
      },
      {
        sql: `INSERT INTO componentClaim (componentId, claimedBy, status, startedAt) VALUES (?1, 'hand', 'operational', ?2)`,
        values: [id, clock.nowMs],
      },
      {
        sql: `INSERT INTO componentStatusSpan (id, componentId, status, startedAt) VALUES (?1, ?1, 'operational', ?2)`,
        values: [id, clock.nowMs],
      },
    ]),
  ];
  await store.contentWrites.write({
    change: describeChange('setUp'),
    seenRevision: null,
    plan: () => Promise.resolve({ statements, replacedTexts: [] }),
  });
  return {
    database,
    store,
    clock,
    services: createStatusContentServices(store, { clock, random }),
  };
}

/** Makes the public model of the page as the publishing pass does. */
export async function readAdminModel(
  { clock, store }: IAdminPage,
  emergencyFileIds: readonly string[] = [],
): Promise<ISiteModel> {
  const rowsService = new SiteRowsService(store.reader);
  const contents = new SiteContentService(
    store.reader,
    rowsService,
    new SiteFiguresService(new OverallStatusService(), new UptimeDayService(), new UptimeService()),
    {
      localTimes: new LocalTimeService(clock),
      linkedPageStates: new LinkedPageStateService(clock),
    },
  );
  const content = await contents.readContent('page', clock.nowMs);
  const edition = {
    ...{ serial: 1, changedAtMs: content.lastWrittenAtMs ?? 0, emergencyFileIds },
    publicUrl: 'https://status.example.com',
  };
  return new SiteModelMapperService().mapSiteModel({ ...content, edition });
}

/** @returns the request of one file, whose id is that of its change. */
export function toFileRequest({ id }: Pick<EmergencyFile, 'id'>): IContentRequest {
  return {
    change: { id, pageId: 'page', actor: { kind: ChangeActorKind.emergency, id: null } },
    seenRevision: null,
  };
}

/**
 * Takes one file into the database at the moment it was written, as the admin does.
 *
 * @returns whether the page is now what readers must see. It is not when only the text of a file about a downtime could be
 *   taken, for which the services have no way yet.
 */
export async function takeIn(page: IAdminPage, file: EmergencyFile): Promise<boolean> {
  page.clock.nowMs = readFileTime(file);
  try {
    await applyFile(page.services, file);
  } catch (error) {
    if (!(error instanceof DomainException)) throw error;
    const { displayAt, message, updateId } = toEmergencyUpdate(file);
    const isAddable = message !== undefined && !isOpeningAction(file.action);
    if (!isAddable) return true;
    if (isDowntimeAction(file.action)) return false;
    const incidentId = file.incidentId ?? '';
    await page.services.incidents.update(toFileRequest(file), incidentId, {
      ...{ displayAt, message, updateId },
    });
  }
  await page.store.outsideWrites.write([
    {
      sql: "INSERT INTO emergencyEntry (id, state, documentJson, seenAt) VALUES (?1, 'takenIn', '{}', 0)",
      values: [file.id],
    },
  ]);
  return true;
}

/** Makes the change of a file through the admin's services. */
async function applyFile(services: IStatusContentServices, file: EmergencyFile): Promise<void> {
  const request = toFileRequest(file);
  const incidentId = file.incidentId ?? '';
  if (file.action === EmergencyAction.openIncident) {
    await services.incidents.open(request, toIncidentOpening(file, file.fields));
  } else if (file.action === EmergencyAction.addDowntime) {
    await services.downtimes.open(request, toDowntimeOpening(file, file.fields));
  } else if (file.action === EmergencyAction.setComponent) {
    const { componentId, status } = file.fields;
    await services.components.change(request, componentId, { ownStatus: status });
  } else if (file.action === EmergencyAction.changeDowntime) {
    const { displayAt, message, updateId } = toEmergencyUpdate(file);
    await services.downtimes.change(request, incidentId, {
      ...toChangedWindow(file),
      ...(message === undefined ? {} : { displayAt, message, updateId }),
    });
  } else if (isDowntimeAction(file.action)) {
    const { displayAt, message, state, updateId } = toEmergencyUpdate(file);
    await services.downtimes.update(request, incidentId, { displayAt, message, state, updateId });
  } else {
    await services.incidents.update(request, incidentId, toEmergencyUpdate(file));
  }
}

/** @returns a claim with a status given as text. */
export function claim(
  id: string,
  status: `${ComponentStatus}`,
): {
  id: string;
  status: ComponentStatus;
} {
  return { id, status: status as ComponentStatus };
}
