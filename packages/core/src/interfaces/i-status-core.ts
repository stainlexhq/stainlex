import type { IStatusModule } from '@stainlex/status';
import type { IStatusServerModule } from '@stainlex/status-server';

/** The status page as the front ends reach it, `IStainlexCore.status` (F50, design part 1 §3). */
export interface IStatusCore {
  /** The rules, the renderer and the publisher: all that writing without the admin needs. */
  readonly statusModule: IStatusModule;

  /**
   * Loads and builds the admin, for the commands that run it.
   *
   * @returns the admin's module, over {@link statusModule}.
   */
  loadServerModule(): Promise<IStatusServerModule>;
}
