import type { IStatusDatabase } from '../ports/status-database.port.js';
import type { IStatusStore } from './i-status-store.js';

/**
 * What `createStatusModule` gives (F50, design part 1 §3).
 *
 * @remarks
 * The services join it task by task. It holds no database itself, because writing without the admin has none.
 */
export interface IStatusModule {
  /**
   * Makes the services that read and write an open status database (F50, design part 1 §4.2).
   *
   * @param database - the open database, its schema up to date.
   * @returns the store; whoever opened the database gives this to the other services, never the database.
   */
  createStore(database: IStatusDatabase): IStatusStore;
}
