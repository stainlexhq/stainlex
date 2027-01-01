import type { IStatusContentServices, IStatusReader } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { AdminFormService } from '../services/admin-form.service.js';
import type { AdminPageService } from '../services/admin-page.service.js';
import type { ChangeFormService } from '../services/change-form.service.js';
import type { ChangeSetbackService } from '../services/change-setback.service.js';
import type { MemberService } from '../services/member.service.js';
import type { TellChoiceService } from '../services/tell-choice.service.js';

/** What `createIncidentRoutes` is built from: the parts the screens of the admin share. */
export interface IIncidentScreenParts {
  /** Reads the status page, and answers. */
  pages: AdminPageService;
  /** Reads and changes what the page shows. */
  content: IStatusContentServices;
  /** Draws forms and their fields. */
  forms: AdminFormService;
  /** Makes and reads what every change carries. */
  changeForms: ChangeFormService;
  /** Says why a change was not saved. */
  setbacks: ChangeSetbackService;
  /** Knows what people are called. */
  members: MemberService;
  /** Reads the database. */
  reader: IStatusReader;
  /** Knows who will be told, and decides whether they are. */
  tells: TellChoiceService;
  /** The only source of now. */
  clock: IClock;
}
