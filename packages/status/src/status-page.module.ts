import type { IStatusPageServices } from './interfaces/i-status-page-services.js';
import { ApiV2ComponentService } from './services/api-v2-component.service.js';
import { ApiV2IncidentService } from './services/api-v2-incident.service.js';
import { ApiV2SummaryService } from './services/api-v2-summary.service.js';
import { ComponentListService } from './services/component-list.service.js';
import { EventBlockService } from './services/event-block.service.js';
import { EventListService } from './services/event-list.service.js';
import { FrontPageService } from './services/front-page.service.js';
import { PageAssetService } from './services/page-asset.service.js';
import { PageEventsService } from './services/page-events.service.js';
import { PageHeadlineService } from './services/page-headline.service.js';
import { PageShellService } from './services/page-shell.service.js';
import { PageTimeService } from './services/page-time.service.js';
import { TroubleDaysService } from './services/trouble-days.service.js';
import { UptimeBarService } from './services/uptime-bar.service.js';

/**
 * Builds the services that draw the public page (F50, design part 3 §11).
 *
 * @returns the services. They read no clock: everything a page says is in its model.
 */
export function createStatusPageServices(): IStatusPageServices {
  const time = new PageTimeService();
  const blocks = new EventBlockService(time);
  return {
    assets: new PageAssetService(),
    frontPage: new FrontPageService(
      new PageShellService(time),
      new PageEventsService(time),
      new PageHeadlineService(time),
      {
        blocks,
        lists: new EventListService(time, blocks),
        components: new ComponentListService(
          time,
          new UptimeBarService(time),
          new TroubleDaysService(time),
        ),
      },
    ),
    apiV2: new ApiV2SummaryService(new ApiV2ComponentService(), new ApiV2IncidentService()),
  };
}
