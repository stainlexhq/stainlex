import type { IStatusEmailConfig } from './i-status-email-config.js';
import type { IStatusSignInConfig } from './i-status-sign-in-config.js';
import type { IStatusTeamAlertsConfig } from './i-status-team-alerts-config.js';

/**
 * The host's file, `status.yml`, as the server uses it (F50, design appendix §B): the parts that are off are left out,
 * the defaults are filled in and each secret is the value of its variable.
 *
 * @remarks
 * It holds secrets, so it is never printed or logged.
 */
export interface IStatusConfig {
  /** Where readers go. */
  publicUrl?: string;
  /** Where the team goes: another host than {@link publicUrl}. */
  adminUrl?: string;
  /** Where subscribers confirm, change and leave; without it nobody can sign up by email. */
  subscriberUrl?: string;
  /**
   * {@link subscriberUrl} as the file has it, while sign-up by email is off, such as when the login of the mail server is
   * missing. The links in the emails sent before lead there, and whoever has one must be able to leave.
   */
  leaveUrl?: string;
  /** The public store: `s3://…`, `gs://…` or a folder. */
  publishTo?: string;
  /** The private store of the backups. */
  backupTo?: string;
  /** The histories of the monitors, each written by a monitor's `--history`. */
  monitorHistory?: readonly string[];
  /** The address called after each good tick. */
  heartbeatUrl?: string;
  /** How many proxies in front of the admin may say who the client is. */
  trustedProxies: number;
  /** How the team signs in, beside the host command that always works. */
  signIn?: IStatusSignInConfig;
  /** How mail is sent. */
  email?: IStatusEmailConfig;
  /** Where the team is alerted. */
  teamAlerts?: IStatusTeamAlertsConfig;
}
