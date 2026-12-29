import type { EmergencyPublishService } from '../services/emergency-publish.service.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IEmergencyPublication } from './i-emergency-outcome.js';
import type { IPageFileSource } from './i-page-file-source.js';

/** From where and to where a page moves without the admin (F50, design appendix §C, `publish --to`). */
export interface IPageMoveRequest {
  /** Where readers open the page. */
  source: IPageFileSource;
  /** The new store. */
  target: IPublishTarget;
  /** Writes to the new store. */
  publisher: Pick<EmergencyPublishService, 'publish'>;
}

/** What came of moving a page without the admin. */
export interface IPageMoveOutcome extends IEmergencyPublication {
  /** How many files were copied from where the page was. */
  copiedCount: number;
  /** The files the new store lacks and nobody could draw, in the order of their keys. */
  missingKeys: readonly string[];
}
