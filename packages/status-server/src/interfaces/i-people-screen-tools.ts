import type { IClock } from '@stainlex/writer-kit';

import type { AdminPageService } from '../services/admin-page.service.js';
import type { ApiKeyContentService } from '../services/api-key-content.service.js';
import type { ApiKeyService } from '../services/api-key.service.js';
import type { ChangeFormService } from '../services/change-form.service.js';
import type { MemberChangeService } from '../services/member-change.service.js';
import type { MemberService } from '../services/member.service.js';
import type { PeopleContentService } from '../services/people-content.service.js';

/** What the screen "People and keys" works with. */
export interface IPeopleScreenTools {
  /** Reads the status page, and answers. */
  pages: AdminPageService;
  /** Reads the people. */
  members: MemberService;
  /** Changes them. */
  memberChanges: MemberChangeService;
  /** Makes, lists and ends the keys. */
  keys: ApiKeyService;
  /** Reads what every change carries. */
  changeForms: ChangeFormService;
  /** Draws the people. */
  peopleContent: PeopleContentService;
  /** Draws the keys. */
  keyContent: ApiKeyContentService;
  /** The only source of now. */
  clock: IClock;
}
