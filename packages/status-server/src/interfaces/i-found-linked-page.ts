import type { IClock } from '@stainlex/writer-kit';
import type { IStatusStore } from '@stainlex/status';

import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';
import type { ILinkedPageAnswer } from './i-linked-page-answer.js';

/** What a look-up works with (F50, hub design H7). */
export interface ILinkedPageLookUpParts {
  /** Calls the pages. */
  guardedFetch: IGuardedFetch;
  /** Lets one look-up run at a time. */
  leases: IStatusStore['leases'];
  /** The only source of now. */
  clock: IClock;
  /** Why a host of our own is refused, by the host. */
  ownHosts: ReadonlyMap<string, string>;
}

/** What a look-up refuses beside our own hosts. */
export interface ILookUpLimits {
  /** The id of this page, which another address of it gives away. */
  pageId: string;
  /** The addresses that are on the list. */
  takenUrls: ReadonlySet<string>;
}

/** What came of one address that somebody pasted (F50, hub design H7). */
export interface IFoundLinkedPage {
  /** The address as it was pasted, brought to `https://` and a host; as it was typed when that cannot be done. */
  typedUrl: string;
  /** The address to save: where the redirects end when there is a state, else the pasted one. */
  url: string;
  /** What the page calls itself; its host when it does not say. */
  name: string;
  /** What it says of itself; `null` when it was not asked. */
  answer: ILinkedPageAnswer | null;
  /** When that came, in milliseconds since 1970. */
  triedAtMs: number;
  /** Why it cannot be added at all; `null` when it can. */
  refusal: string | null;
}

/** One pasted address on the screen, with what the person filled in. */
export interface IFoundRow {
  /** What the look-up found. */
  found: IFoundLinkedPage;
  /** The name it gets; `null` for a page that is offered as a link only. */
  name: string | null;
  /** The group; empty for none. */
  groupName: string;
  /** Whether it is to be added as a link without a state. */
  isLinkOnly: boolean;
  /** What is wrong with the name. */
  nameError?: string;
  /** What is wrong with the group. */
  groupError?: string;
}

/** The names of the fields that belong to one address on the screen. */
export interface IFoundFieldNames {
  /** What the page is called. */
  readonly name: string;
  /** Its group. */
  readonly group: string;
  /** The box that adds it as a link without a state. */
  readonly link: string;
}

/** One address of the sent form, as the person left it. */
export type ISentRow = Pick<IFoundRow, 'name' | 'groupName' | 'isLinkOnly'> &
  Pick<IFoundLinkedPage, 'typedUrl'>;
