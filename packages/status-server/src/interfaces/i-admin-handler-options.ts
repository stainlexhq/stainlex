import type { IHttpRequester } from '@stainlex/monitor';
import type {
  ICatchUpGate,
  IPublishTarget,
  IStatusEmailConfig,
  IStatusSignInConfig,
  IStatusStore,
  RestoreCatchUpService,
  StatusConfigPart,
} from '@stainlex/status';
import type { CustomFetch } from 'openid-client';

import type { IGuardedFetch } from '../ports/guarded-fetch.port.js';
import type { TeamAlertService } from '../services/team-alert.service.js';
import type { IAdminMailOptions } from './i-admin-mail-options.js';
import type { IDoctorSources } from './i-doctor-options.js';
import type { RunInBackground } from './i-import-run.js';
import type { IRequestHandlerOptions } from './i-request-handler-options.js';

/** What the admin needs to know of the host it runs on (F50, design part 1 §3). */
export interface IAdminHandlerOptions extends IRequestHandlerOptions {
  /** The store of the open status database, which has the schema of this release. */
  store: IStatusStore;
  /** The store the page is published to, which also holds the team's logos and icon. */
  publishTarget: IPublishTarget;
  /** Calls the status pages that somebody pastes into the status hub. */
  guardedFetch: IGuardedFetch;
  /** Reads the Statuspage account that somebody imports. */
  httpRequester: IHttpRequester;
  /** Ends what goes on behind the answers when the server stops; without it nothing does. */
  stopSignal?: AbortSignal;
  /** Does work that goes on after an answer, and that the host waits for before it stops; by itself, when left out. */
  runInBackground?: RunInBackground;
  /** `adminUrl` of `status.yml`: the only address whose pages may change anything. */
  adminUrl: string;
  /** `publicUrl` of `status.yml`, where the menu's link to the public page goes; `null` when it does not say. */
  publicUrl: string | null;
  /** `subscriberUrl` of `status.yml`, so that a preview has the sign-up for emails too; without it there is none. */
  subscriberUrl?: string | undefined;
  /** The version of stainlex, which `GET P/preview` names. */
  generator: string;
  /** `signIn` of `status.yml`, the parts that are on; without it only the link of the host signs in. */
  signIn?: IStatusSignInConfig | undefined;
  /** `monitorHistory` of `status.yml`, for what the screens say about the monitor; without it none is read. */
  monitorHistory?: readonly string[] | undefined;
  /** How mail goes out; without it nobody gets a sign-in link by email. */
  mail?: IAdminMailOptions | null;
  /** `email` of `status.yml`, for the test email; without it, or without `subscriberUrl`, nobody can sign up. */
  email?: IStatusEmailConfig | undefined;
  /** Says whether the clock may change the page now, for what the screens say about downtime. */
  catchUpGate: ICatchUpGate;
  /** The parts of `status.yml` that a fault switches off, for Home to say so; none when left out. */
  offParts?: readonly StatusConfigPart[];
  /** Whether the team is told on any channel when something stops, for the checklist on Home; not, when left out. */
  hasTeamAlerts?: boolean;
  /** Tells the team when the API adds too many subscribers; nobody is told, when left out. */
  alerts?: Pick<TeamAlertService, 'tell'>;
  /** Whether `backupTo` names a store, for the checklist on Home; not, when left out. */
  hasBackups?: boolean;
  /** Finds what a restored page lacks, for Home; without it Home only says that the page was restored. */
  restoreCatchUp?: Pick<RestoreCatchUpService, 'readFindings'>;
  /** What `GET P/doctor` looks at; without it there is no such call. */
  doctor?: IDoctorSources;
  /** Another `fetch` than the platform's for the calls to the sign-in providers, for a test. */
  fetchFromProvider?: CustomFetch;
}
