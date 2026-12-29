import type { AdminFormService } from '../services/admin-form.service.js';
import type { AdminShellService } from '../services/admin-shell.service.js';
import type { PageBrandService } from '../services/page-brand.service.js';
import type { SessionService } from '../services/session.service.js';

/** What the pages that say no are drawn with. */
export interface IRefusalPageParts {
  /** Frames the pages. */
  shell: AdminShellService;
  /** Draws the hidden fields of a kept form. */
  forms: AdminFormService;
  /** Knows whether somebody is signed in, who then gets the menu. */
  sessions: Pick<SessionService, 'readSession'>;
  /** Knows whose admin it is, for the head of the menu. */
  brands: Pick<PageBrandService, 'readBrand'>;
  /** Where readers go; `null` when `status.yml` does not say. */
  publicUrl: string | null;
}
