import type { ILinkedPage, ILinkedPageRead, IStatusStore, LogLine } from '@stainlex/status';

import type { LinkedPageAdditionService } from '../services/linked-page-addition.service.js';
import type { LinkedPageLookUpService } from '../services/linked-page-look-up.service.js';
import type { TeamImageService } from '../services/team-image.service.js';
import type { IAdminPage } from './i-admin-page.js';
import type { IComponentScreenTools } from './i-component-screen-tools.js';
import type { IPersonZone } from './i-person-zone.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** What finds and adds the pages of the status hub, for its screens and its API. */
export interface ILinkedPageTools {
  /** Adds what was looked up. */
  additions: LinkedPageAdditionService;
  /** Asks the pages somebody pasted. */
  lookUps: LinkedPageLookUpService;
}

/** What the screens of the status hub work with (F50, hub design H3.4). */
export interface ILinkedPageScreenTools
  extends
    ILinkedPageTools,
    Pick<
      IComponentScreenTools,
      'pages' | 'content' | 'forms' | 'changeForms' | 'setbacks' | 'clock'
    > {
  /** Keeps the first state of a page that is added. */
  store: Pick<IStatusStore, 'outsideWrites'>;
  /** Keeps the logos. */
  images: TeamImageService;
  /** Told, in one line, of a file the store did not take. */
  reportFailure: (line: LogLine) => void;
}

/** What the screens of the status hub draw from: who looks, and the list as it is now. */
export interface ILinkedPageScreenView {
  /** The page. Its revision was read before the rest, so that a change in between is noticed. */
  page: IAdminPage;
  /** Who looks. */
  member: ISignedInMember;
  /** Whether that person may change anything. */
  isEditor: boolean;
  /** The zone in which that person reads times. */
  zone: IPersonZone;
  /** Now, in milliseconds since 1970. */
  nowMs: number;
  /** The lines, in the page's order. */
  lines: readonly ILinkedPage[];
  /** What was read of each line, by its id; none for a line that was never tried. */
  reads: ReadonlyMap<string, ILinkedPageRead>;
}

/** Lines that stand together: those of a group, or some without one. */
export interface ILinkedPageGroup {
  /** The group; `null` for lines without one. */
  groupName: string | null;
  /** Its lines, in order; never none. */
  lines: ILinkedPage[];
}

/** What is wrong with one of the short forms of the list, when it was just sent. */
export interface ILinkedPageFault {
  /** Which form it is. */
  action: 'lookUp' | 'title' | 'renameGroup';
  /** What was typed. */
  value: string;
  /** What is wrong with it; left out when it only has to be sent again. */
  error?: string;
}

/** What the list shows besides its lines. */
export interface ILinkedPageListState {
  /** The title of the list as it is saved; empty while it has none. */
  title: string;
  /** What is wrong with one of the short forms; `null` for nothing. */
  fault: ILinkedPageFault | null;
  /** The id of a line whose group gets another name now; `null` for none. */
  renamedLineId: string | null;
}
