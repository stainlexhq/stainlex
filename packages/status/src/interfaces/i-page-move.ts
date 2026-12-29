import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { EmergencyPublishService } from '../services/emergency-publish.service.js';
import type { IEmergencyPublication } from './i-emergency-outcome.js';
import type { IPageFileSource } from './i-page-file-source.js';

/** The store a page moves away from. */
export interface IOldPageStore extends IPageFileSource, Pick<IPublishTarget, 'list'> {}

/** From where and to where a page moves without the admin (F50, design appendix §C, `publish --to`). */
export interface IPageMoveRequest {
  /** The store the page is in; `null` when nobody named it. It may be down, or need another key. */
  oldStore: IOldPageStore | null;
  /** Where readers open the page; `null` when nobody named it. It may be down too. */
  publicSource: IPageFileSource | null;
  /** The new store. */
  target: IPublishTarget;
  /** The address of the new store, for a message. */
  targetAddress: string;
  /** Writes to the new store. */
  publisher: Pick<EmergencyPublishService, 'publish'>;
}

/** What came of moving a page without the admin. */
export interface IPageMoveOutcome extends IEmergencyPublication {
  /** How many files were copied. */
  copiedCount: number;
  /** From where they were copied; `null` when neither place gave the page, or the page does not move. */
  copiedFrom: string | null;
  /** The files the new store lacks and nobody could draw, in the order of their keys. */
  missingKeys: readonly string[];
}
