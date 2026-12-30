import type { ApiV2LinkedStatus } from '@stainlex/status';

/** One page of the status hub as the API gives it (F50, hub design H3.4). Its keys are ours: Statuspage has no such thing. */
export interface IApiLinkedPage {
  /** Its id. */
  id: string;
  /** The page whose list it is on. */
  page_id: string;
  /** What readers see. */
  name: string;
  /** Where readers go and what is read: `https://` and a host. */
  url: string;
  /** The word it stands under; `null` for none. */
  group: string | null;
  /** Its place in the whole list, from 0. */
  position: number;
  /** Whether its state is read and shown; `false` for a link. */
  is_read: boolean;
  /** What readers see of its state, in the words of `/api/v2`; `null` for a link. */
  status: ApiV2LinkedStatus | null;
  /** Since when; for `unknown` the last good read. */
  since: string | null;
  /** Why the last read gave no state, a sentence of ours. */
  problem: string | null;
  /** When it was added. */
  created_at: string;
  /** When its own fields were last changed. */
  updated_at: string;
}

/** What a look-up found of one address. */
export interface IApiFoundPage extends Pick<IApiLinkedPage, 'name' | 'status' | 'problem'> {
  /** The address as it was sent, brought to `https://` and a host where that can be done. */
  address: string;
  /** The address that would be saved; `null` for what is no address. */
  url: string | null;
  /** Why it cannot be added at all; `null` when it can. */
  refusal: string | null;
}

/** The answer of a look-up. */
export interface IApiFoundPages {
  /** What came of each address, in their order. */
  linked_pages: IApiFoundPage[];
}
