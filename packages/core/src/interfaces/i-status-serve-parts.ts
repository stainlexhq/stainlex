import type { IHttpRequester } from '@stainlex/monitor';
import type { IStatusModule } from '@stainlex/status';
import type { IStatusRunnersModule } from '@stainlex/status-runners';
import type { IStatusServerModule } from '@stainlex/status-server';
import type { IClock } from '@stainlex/writer-kit';

import type { PageStoreService } from '../services/page-store.service.js';

/** What the server of the status page is built from. */
export interface IStatusServeParts {
  /** The rules and the publisher. */
  statusModule: IStatusModule;
  /** The admin and the tick: one module for one server. */
  serverModule: IStatusServerModule;
  /** Opens the database, and makes the mailer. */
  runnersModule: IStatusRunnersModule;
  /** Opens the public store, and refuses one that cannot be used. */
  pageStoreService: PageStoreService;
  /** Posts to Slack and pings the heartbeat. */
  httpRequester: IHttpRequester;
  /** The only source of now. */
  clock: IClock;
  /** The version of stainlex, for `publish.json`. */
  generator: string;
}
