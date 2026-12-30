import type { ISubscriberConsent } from '@stainlex/status';

/** What a new subscriber is made with. Whoever is there already keeps their id and their token. */
export interface INewSubscriberSeed {
  /** Their id. */
  id: string;
  /** The token of their own links. */
  linkToken: string;
  /** When and where they were asked for. Their own yes takes its place. */
  consent: ISubscriberConsent;
}
