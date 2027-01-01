import type { IClock } from '@stainlex/writer-kit';

import type { IStatusPageServices } from './interfaces/i-status-page-services.js';
import { ApiV2ComponentService } from './services/api-v2-component.service.js';
import { ApiV2IncidentService } from './services/api-v2-incident.service.js';
import { ApiV2SummaryService } from './services/api-v2-summary.service.js';
import { AtomFeedService } from './services/atom-feed.service.js';
import { ComponentListService } from './services/component-list.service.js';
import { CustomHtmlService } from './services/custom-html.service.js';
import { EventBlockService } from './services/event-block.service.js';
import { EventListService } from './services/event-list.service.js';
import { FeedDocumentService } from './services/feed-document.service.js';
import { FrontPageService } from './services/front-page.service.js';
import { HistoryPageService } from './services/history-page.service.js';
import { HubHeadlineService } from './services/hub-headline.service.js';
import { IncidentMarkdownService } from './services/incident-markdown.service.js';
import { IncidentPageService } from './services/incident-page.service.js';
import { LinkedPageListService } from './services/linked-page-list.service.js';
import { LocalTimeService } from './services/local-time.service.js';
import { NotFoundPageService } from './services/not-found-page.service.js';
import { PageAssetService } from './services/page-asset.service.js';
import { PageEventsService } from './services/page-events.service.js';
import { PageHeadlineService } from './services/page-headline.service.js';
import { PageShellService } from './services/page-shell.service.js';
import { PageTimeService } from './services/page-time.service.js';
import { RssFeedService } from './services/rss-feed.service.js';
import { SignUpFormService } from './services/sign-up-form.service.js';
import { TroubleDaysService } from './services/trouble-days.service.js';
import { UptimeService } from './services/uptime.service.js';
import { UptimeBarService } from './services/uptime-bar.service.js';
import { UptimeDayService } from './services/uptime-day.service.js';
import { UptimePageService } from './services/uptime-page.service.js';

/** `LocalTimeService` asks its clock only whether a typed time is past. A page cuts days, and must not depend on now. */
const unusedClock: IClock = { now: () => new Date(0) };

/**
 * Builds the services that draw the public page (F50, design part 3 §11).
 *
 * @returns the services. They read no clock: everything a page says is in its model.
 */
export function createStatusPageServices(): IStatusPageServices {
  const time = new PageTimeService();
  const markdown = new IncidentMarkdownService();
  const blocks = new EventBlockService(time, markdown);
  const lists = new EventListService(time, blocks, markdown);
  const shell = new PageShellService(time, new CustomHtmlService());
  const events = new PageEventsService(time);
  const headlines = new PageHeadlineService(time, new HubHeadlineService(time));
  return {
    assets: new PageAssetService(),
    frontPage: new FrontPageService(shell, events, headlines, {
      blocks,
      lists,
      components: new ComponentListService(
        time,
        new UptimeBarService(time),
        new TroubleDaysService(time),
      ),
      linkedPages: new LinkedPageListService(time),
      signUp: new SignUpFormService(),
    }),
    historyPage: new HistoryPageService(shell, time, lists),
    uptimePage: new UptimePageService(shell, time, {
      localTimes: new LocalTimeService(unusedClock),
      uptimeDays: new UptimeDayService(),
      uptimes: new UptimeService(),
    }),
    incidentPage: new IncidentPageService(shell, time, blocks, markdown),
    notFoundPage: new NotFoundPageService(shell),
    apiV2: new ApiV2SummaryService(
      new ApiV2ComponentService(),
      new ApiV2IncidentService(),
      events,
      headlines,
    ),
    feeds: new FeedDocumentService(time, markdown, new RssFeedService(), new AtomFeedService()),
  };
}
