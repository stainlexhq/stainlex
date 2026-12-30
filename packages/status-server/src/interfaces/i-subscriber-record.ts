import type { ISubscriber, ISubscriberChoice } from '@stainlex/status';

/**
 * What we keep of a person, for their own page (F50, design part 3 §17).
 *
 * @remarks
 * Personal data: only the page and the file behind the person's own link show it.
 */
export interface ISubscriberRecord extends Pick<
  ISubscriber,
  | 'address'
  | 'confirmedAt'
  | 'consent'
  | 'createdAt'
  | 'id'
  | 'isWholePage'
  | 'quarantinedAt'
  | 'state'
> {
  /** The name of the page, for the words they agree to. */
  pageName: string;
  /** Every component on the page, and whether they chose it. */
  choices: readonly ISubscriberChoice[];
}
