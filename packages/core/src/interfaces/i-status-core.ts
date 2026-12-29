import type { IStatusModule, StatusConfigService } from '@stainlex/status';
import type { IStatusServerModule } from '@stainlex/status-server';

import type { IStatusInitOutcome } from './i-status-init-outcome.js';
import type { IStatusInitRequest } from './i-status-init-request.js';

/** The status page as the front ends reach it, `IStainlexCore.status` (F50, design part 1 §3). */
export interface IStatusCore {
  /** The rules, the renderer and the publisher: all that writing without the admin needs. */
  readonly statusModule: IStatusModule;

  /** Reads `status.yml`: the whole of it, or `publishTo` alone for a command that writes without the admin. */
  readonly statusConfigService: Pick<StatusConfigService, 'load' | 'readPublishTo'>;

  /**
   * Loads and builds the admin, for the commands that run it.
   *
   * @returns the admin's module, over {@link statusModule}.
   */
  loadServerModule(): Promise<IStatusServerModule>;

  /**
   * Writes the files of a new status page into the start directory (`status init`), after it has tried the store and the
   * address.
   *
   * @param request - the options, and the way to ask for the store's key.
   * @returns what was written and what to do next; rejects when an option cannot be used or a file is in the way.
   */
  init(request: IStatusInitRequest): Promise<IStatusInitOutcome>;
}
