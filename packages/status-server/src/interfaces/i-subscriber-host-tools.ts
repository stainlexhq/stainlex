import type { SubscriberChangeService } from '../services/subscriber-change.service.js';
import type { SubscriberExportService } from '../services/subscriber-export.service.js';
import type { SubscriberListImportService } from '../services/subscriber-list-import.service.js';
import type { SubscriberListService } from '../services/subscriber-list.service.js';

/** What the commands on the server do with subscribers (F50, design appendix §C). They need no running admin. */
export interface ISubscriberHostTools {
  /** Finds those whom a command names. */
  lists: SubscriberListService;
  /** Deletes them. */
  changes: SubscriberChangeService;
  /** Writes the files with all of them. */
  exports: SubscriberExportService;
  /** Imports a file with some. */
  imports: SubscriberListImportService;
}
