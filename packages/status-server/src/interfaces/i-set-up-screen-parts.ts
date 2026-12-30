import type { IStatusContentServices, IStatusReader } from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

import type { ISecretSource } from '../ports/secret-source.port.js';
import type { AdminFormService } from '../services/admin-form.service.js';
import type { AdminPageService } from '../services/admin-page.service.js';
import type { AdminShellService } from '../services/admin-shell.service.js';

/** What the set-up screen works with (F50, design part 1 §0.1). */
export interface ISetUpScreenParts {
  /** Knows whether there is a page. */
  reader: IStatusReader;
  /** Makes the page. */
  pageSettings: IStatusContentServices['pageSettings'];
  /** Reads the page once there is one, and answers. */
  pages: AdminPageService;
  /** Frames the screen while there is none. */
  shell: AdminShellService;
  /** Draws the fields. */
  forms: AdminFormService;
  /** For the id of the page. */
  random: IRandom;
  /** Makes the key of the subscribers' hashes. */
  secretSource: ISecretSource;
  /** Where readers go; `null` when `status.yml` does not say. */
  publicUrl: string | null;
}
