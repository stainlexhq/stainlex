import type { IHttpRequester } from '@stainlex/monitor';
import type { IPublishTarget, IStatusModule, StoreConditionCheckService } from '@stainlex/status';
import type { IStatusRunnersModule, StoreCredentialsService } from '@stainlex/status-runners';
import type { IStatusServerModule } from '@stainlex/status-server';
import type { IClock } from '@stainlex/writer-kit';

/** What the server of the status page is built from. */
export interface IStatusServeParts {
  /** The rules and the publisher. */
  statusModule: IStatusModule;
  /** The admin and the tick: one module for one server. */
  serverModule: IStatusServerModule;
  /** Opens the database, and makes the mailer. */
  runnersModule: IStatusRunnersModule;
  /** Finds a key that cannot work. */
  storeCredentialsService: Pick<StoreCredentialsService, 'checkCredentials'>;
  /** Tests that the store keeps the conditions of a write. */
  storeConditionCheckService: Pick<StoreConditionCheckService, 'check'>;
  /**
   * Opens the public store.
   *
   * @param address - `publishTo` of `status.yml`.
   * @param directory - the folder that a relative one is in.
   */
  openPageStore: (address: string, directory: string) => IPublishTarget;
  /**
   * Opens a store of the monitor's history, with the monitor's own variables. Nothing is ever written there.
   *
   * @param address - one of `monitorHistory` of `status.yml`.
   * @param directory - the folder that a relative one is in.
   */
  openHistoryStore: (address: string, directory: string) => Pick<IPublishTarget, 'list' | 'read'>;
  /** Posts to Slack and pings the heartbeat. */
  httpRequester: IHttpRequester;
  /** The only source of now. */
  clock: IClock;
  /** The version of stainlex, for `publish.json`. */
  generator: string;
}
