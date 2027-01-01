import { PageTimeService } from '@stainlex/status';

import type { IHomeScreenParts } from './interfaces/i-home-screen-parts.js';
import type { Route } from './interfaces/i-route.js';
import { ChangeLogScreenService } from './services/change-log-screen.service.js';
import { ChangeThingsService } from './services/change-things.service.js';
import { ConflictScreenService } from './services/conflict-screen.service.js';
import { HomeChecklistService } from './services/home-checklist.service.js';
import { HomeCheckTroubleService } from './services/home-check-trouble.service.js';
import { HomeContextService } from './services/home-context.service.js';
import { HomeLinkedPageTroubleService } from './services/home-linked-page-trouble.service.js';
import { HomeRestoredService } from './services/home-restored.service.js';
import { HomeScreenService } from './services/home-screen.service.js';
import { HomeTroubleService } from './services/home-trouble.service.js';
import { HomeUntoldService } from './services/home-untold.service.js';
import { HomeWaitingService } from './services/home-waiting.service.js';
import { IncidentFormService } from './services/incident-form.service.js';
import { IncidentPageService } from './services/incident-page.service.js';
import { IncidentPanelService } from './services/incident-panel.service.js';
import { UntoldUpdatesService } from './services/untold-updates.service.js';

/**
 * Builds Home and the change log (F50, design appendix §D, screens 1 and 9).
 *
 * @param parts - what every screen of the admin is built from, and what the host says of itself.
 * @returns their lines for the route table.
 */
export function createHomeRoutes(parts: IHomeScreenParts): readonly Route[] {
  const { pages, content, forms, changeForms, clock } = parts;
  const pageTime = new PageTimeService();
  const drafts = new IncidentPanelService(new IncidentFormService(forms, changeForms), parts.tells);
  const home = new HomeScreenService(parts, {
    views: new IncidentPageService(pages, content, clock),
    restored: new HomeRestoredService(parts),
    troubles: new HomeTroubleService(
      parts,
      new HomeCheckTroubleService(parts),
      new HomeLinkedPageTroubleService(parts),
    ),
    waiting: new HomeWaitingService(content, drafts),
    untold: new HomeUntoldService(
      parts,
      new UntoldUpdatesService(parts.store, content, parts.tells),
    ),
    context: new HomeContextService(parts, new HomeChecklistService(parts), pageTime),
  });
  const conflicts = new ConflictScreenService(parts);
  const things = new ChangeThingsService(parts);
  const log = new ChangeLogScreenService(parts, things, pageTime, conflicts);
  return [...home.buildRoutes(), ...log.buildRoutes(), ...conflicts.buildRoutes()];
}
