import type { IClock } from '@stainlex/writer-kit';

import type { AdminPageService } from '../services/admin-page.service.js';
import type { ChangeFormService } from '../services/change-form.service.js';
import type { QueueScreenService } from '../services/queue-screen.service.js';
import type { SubscriberChangeService } from '../services/subscriber-change.service.js';
import type { SubscriberContentService } from '../services/subscriber-content.service.js';
import type { SubscriberExportService } from '../services/subscriber-export.service.js';
import type { SubscriberListService } from '../services/subscriber-list.service.js';
import type { SubscriberPersonService } from '../services/subscriber-person.service.js';
import type { SubscriberRecordService } from '../services/subscriber-record.service.js';
import type { IAdminPage } from './i-admin-page.js';
import type { ISubscriberFilter, ISubscriberListPart } from './i-listed-subscriber.js';
import type { IPersonZone } from './i-person-zone.js';
import type { ISignedInMember } from './i-signed-in-member.js';
import type { ISubscriberExport } from './i-subscriber-export.js';
import type { ISubscriberRecord } from './i-subscriber-record.js';

/** What the screen of the subscribers works with (F50, design appendix §D, screen 10). */
export interface ISubscriberScreenParts {
  /** Reads the status page, and answers. */
  pages: AdminPageService;
  /** Reads what every change carries. */
  changeForms: ChangeFormService;
  /** Counts and lists the subscribers. */
  lists: SubscriberListService;
  /** Reads all we keep of one of them. */
  records: SubscriberRecordService;
  /** Deletes them and puts them back. */
  changes: SubscriberChangeService;
  /** Writes the files with all of them. */
  exports: SubscriberExportService;
  /** Reads and draws how the mail stands. */
  queue: QueueScreenService;
  /** Draws the counts, the lists and the forms. */
  content: SubscriberContentService;
  /** Draws one of them. */
  personContent: SubscriberPersonService;
  /** The only source of now. */
  clock: IClock;
}

/** What every view of the screen has. */
export interface ISubscriberView {
  /** The status page. */
  page: IAdminPage;
  /** Who looks. */
  member: ISignedInMember;
  /** The time zone of the person. */
  zone: IPersonZone;
  /** Now. */
  nowMs: number;
}

/** A list on the screen. */
export interface ISubscriberListView extends ISubscriberListPart {
  /** What it is narrowed to: by the address of the screen, or by what was searched for. */
  filter: ISubscriberFilter;
  /** Which part of the list it is, from 1. */
  pageNumber: number;
}

/** One person on the screen. */
export interface ISubscriberPersonView {
  /** All we keep of them. */
  record: ISubscriberRecord;
  /** The same as their file has it: with the names of what they chose, and the emails to them. */
  file: ISubscriberExport;
}

/** One form of the screen, as an owner sent it. */
export interface ISubscriberFormRequest {
  /** The form. */
  form: FormData;
  /** The screen it stood on. */
  view: ISubscriberView;
}
