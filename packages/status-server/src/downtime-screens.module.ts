import {
  DowntimeWindowService,
  LocalTimeService,
  PageTimeService,
  TypedWindowService,
  WindowReadBackService,
} from '@stainlex/status';

import type { IDowntimeClock } from './interfaces/i-downtime-clock.js';
import type { IDowntimeScreenTools } from './interfaces/i-downtime-screen-tools.js';
import type { IDowntimeTellParts } from './interfaces/i-downtime-tell-parts.js';
import type { IIncidentScreenParts } from './interfaces/i-incident-screen-parts.js';
import type { Route } from './interfaces/i-route.js';
import { DeliveryCountService } from './services/delivery-count.service.js';
import { DowntimeChangeService } from './services/downtime-change.service.js';
import { DowntimeCheckService } from './services/downtime-check.service.js';
import { DowntimeContentService } from './services/downtime-content.service.js';
import { DowntimeFormService } from './services/downtime-form.service.js';
import { DowntimeHeadService } from './services/downtime-head.service.js';
import { DowntimeListScreenService } from './services/downtime-list-screen.service.js';
import { DowntimeNewScreenService } from './services/downtime-new-screen.service.js';
import { DowntimePageService } from './services/downtime-page.service.js';
import { DowntimePreviewService } from './services/downtime-preview.service.js';
import { DowntimeScreenService } from './services/downtime-screen.service.js';
import { DowntimeSetbackService } from './services/downtime-setback.service.js';
import { DowntimeTapService } from './services/downtime-tap.service.js';
import { DowntimeTellService } from './services/downtime-tell.service.js';
import { DowntimeUpdateService } from './services/downtime-update.service.js';
import { DowntimeWhenService } from './services/downtime-when.service.js';
import { IncidentFormService } from './services/incident-form.service.js';
import { IncidentPageService } from './services/incident-page.service.js';
import { MailTroubleNoteService } from './services/mail-trouble-note.service.js';

/** @returns what every screen of the downtime works with. */
function createTools(
  { pages, content, forms, changeForms, setbacks, clock }: IIncidentScreenParts,
  tellParts: IDowntimeTellParts,
  taps: DowntimeTapService,
  pageTime: PageTimeService,
): IDowntimeScreenTools {
  const localTime = new LocalTimeService(clock);
  const reader = new TypedWindowService(clock, localTime);
  const windows = new DowntimeWindowService(
    reader,
    new WindowReadBackService(),
    localTime,
    pageTime,
  );
  const fields = new IncidentFormService(forms, changeForms);
  const views = new IncidentPageService(pages, content, clock);
  const heads = new DowntimeHeadService(windows, pageTime, taps, tellParts.downtimeTells);
  const formParts = {
    whens: new DowntimeWhenService(fields, pageTime),
    previews: new DowntimePreviewService(pageTime, tellParts.downtimeClock.hasTeamAlerts),
  };
  return {
    ...{ content, changeForms, windows },
    pages: new DowntimePageService(pages, views, content, heads),
    checks: new DowntimeCheckService(windows, content),
    forms: new DowntimeFormService({
      ...{ ...formParts, forms, changeForms, fields, content, tells: tellParts.downtimeTells },
    }),
    contents: new DowntimeContentService(taps, fields, pageTime, tellParts),
    ...{ tells: tellParts.tells, downtimeTells: tellParts.downtimeTells },
    setbacks: new DowntimeSetbackService(setbacks),
  };
}

/**
 * Builds the downtime screens (F50, design appendix §D, screens 4 and 5).
 *
 * @param parts - what every screen of the admin is built from.
 * @param downtimeClock - what they know of what happens by itself.
 * @returns their lines for the route table.
 */
export function createDowntimeRoutes(
  parts: IIncidentScreenParts,
  downtimeClock: IDowntimeClock,
): readonly Route[] {
  const { forms, changeForms, content, reader, tells } = parts;
  const deliveryCounts = new DeliveryCountService(reader);
  const downtimeTells = new DowntimeTellService(tells, deliveryCounts);
  const mailTroubles = new MailTroubleNoteService(reader);
  const tellParts = { downtimeClock, tells, downtimeTells, deliveryCounts, mailTroubles };
  const pageTime = new PageTimeService();
  const taps = new DowntimeTapService(forms, changeForms, content, downtimeTells);
  const tools = createTools(parts, tellParts, taps, pageTime);
  const additions = new DowntimeNewScreenService(tools);
  const changes = new DowntimeChangeService(tools);
  const updates = new DowntimeUpdateService(tools);
  return [
    ...new DowntimeListScreenService(tools.pages, content, pageTime).buildRoutes(),
    ...additions.buildRoutes(),
    ...new DowntimeScreenService(tools, taps, { changes, updates, additions }).buildRoutes(),
  ];
}
