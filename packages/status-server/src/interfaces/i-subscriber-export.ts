import type { DeliveryState, NoticeKind } from '@stainlex/status';

/** One email in {@link ISubscriberExport}. */
export interface ISubscriberExportEmail {
  /** What it was about. */
  kind: NoticeKind;
  /** When it was asked for, in ISO 8601. */
  at: string;
  /** What became of it. */
  state: DeliveryState;
  /** What the person's mail server said last; `null` when nothing went wrong. */
  reason: string | null;
}

/** The words a person agreed to, in {@link ISubscriberExport}. */
export interface ISubscriberExportConsent {
  /** When, in ISO 8601. */
  at: string;
  /** The words. */
  text: string;
  /** Where. */
  source: string;
  /** Whether they said it here themselves; left out when an import says so for them. */
  isOwn?: true;
}

/**
 * Everything we keep of one person, as the file they can download (F50, design part 3 §17). The token of their links is left
 * out, because whoever is given the file could change the subscription with it.
 */
export interface ISubscriberExport {
  /** Their address. */
  address: string;
  /** Whether they hear of everything. */
  isWholePage: boolean;
  /** The names of the components they chose; none for the whole page. */
  components: readonly string[];
  /** When they signed up, in ISO 8601. */
  signedUpAt: string;
  /** When they confirmed. */
  confirmedAt: string | null;
  /** Since when their address refuses our emails. */
  refusedSince: string | null;
  /** What they agreed to. */
  agreed: ISubscriberExportConsent;
  /** The emails to them that are still known of, the oldest first. */
  emails: readonly ISubscriberExportEmail[];
}
