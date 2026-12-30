import type {
  ISignUpSettings,
  IStatusContentServices,
  LogLine,
  PageFields,
  PagePreviewService,
} from '@stainlex/status';

import type { AdminFormService } from '../services/admin-form.service.js';
import type { AdminPageService } from '../services/admin-page.service.js';
import type { ChangeFormService } from '../services/change-form.service.js';
import type { ChangeSetbackService } from '../services/change-setback.service.js';
import type { CustomTextDraftService } from '../services/custom-text-draft.service.js';
import type { TeamImageService } from '../services/team-image.service.js';
import type { IAdminPage } from './i-admin-page.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** What the screen "Look and settings" works with (F50, design appendix §D, screen 8). */
export interface ISettingsScreenTools {
  /** Reads the status page, and answers. */
  pages: AdminPageService;
  /** Reads and changes the settings. */
  settings: IStatusContentServices['pageSettings'];
  /** Draws the page as it would be. */
  previews: PagePreviewService;
  /** Where readers sign up for emails, for the preview, from `status.yml`; `undefined` while they cannot. */
  signUp: ISignUpSettings | undefined;
  /** Keeps the logos and the icon. */
  images: TeamImageService;
  /** Keeps the team's own CSS and HTML for a preview. */
  customTextDrafts: CustomTextDraftService;
  /** Draws forms and their fields. */
  forms: AdminFormService;
  /** Makes and reads what every change carries. */
  changeForms: ChangeFormService;
  /** Says why a change was not saved. */
  setbacks: ChangeSetbackService;
  /** Told, in one line, of a file the store did not take. */
  reportFailure: (line: LogLine) => void;
}

/** What the screen draws from: who looks, and what is set now. */
export interface ISettingsView {
  /** The page. Its revision was read before the rest, so that a change in between is noticed. */
  page: IAdminPage;
  /** Who looks. */
  member: ISignedInMember;
  /** What is saved. */
  fields: PageFields;
}

/** What the server makes of a sent form with the settings. */
export interface ISettingsReading {
  /** What was sent, to show it again or to save it. It is fit to be saved only while {@link errors} is empty. */
  fields: PageFields;
  /** What is wrong, by the name of the field. */
  errors: ReadonlyMap<string, string>;
}
