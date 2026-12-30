import type { IDoctorSources } from './i-doctor-options.js';

/** What the checks of the mail look at. */
export type IDoctorMailSources = Pick<
  IDoctorSources,
  'config' | 'dnsLookup' | 'openReader' | 'checkMailLogin'
>;
