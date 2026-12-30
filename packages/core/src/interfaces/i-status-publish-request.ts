import type { ISignUpSettings } from '@stainlex/status';

/** The store the page is in now. */
export interface IStatusOwnStore {
  /** `publishTo` of `status.yml`. */
  address: string;
  /** The absolute folder of `status.yml`. */
  directory: string;
}

/** What `status publish` is asked to do (F50, design appendix §C). */
export interface IStatusPublishRequest {
  /** The absolute path of the database, which must be there. */
  databasePath: string;
  /** Where readers open the page: `publicUrl` of `status.yml`. */
  publicUrl: string;
  /** Where readers sign up for emails, from `status.yml`; without it the page has no form for that. */
  signUp?: ISignUpSettings | undefined;
  /** The store to publish to: `publishTo` of `status.yml`, or `--to`. */
  storeAddress: string;
  /** The absolute folder that a store such as `./page` is in. */
  directory: string;
  /** Whether it is another store than the page's own, which lacks its old pages and images. */
  isOtherStore: boolean;
  /** The page's own store when it is another one than {@link storeAddress}: `publishTo`; `null` when it is not named. */
  ownStore: IStatusOwnStore | null;
  /** Whether a person takes it on them that the database may be an old copy, when nobody can read what is published. */
  isOlderAllowed: boolean;
  /** Whether to find out only what would be written. */
  isDryRun: boolean;
  /** Whether to leave out the team's own CSS, header and footer (D263). */
  isPlain: boolean;
}
