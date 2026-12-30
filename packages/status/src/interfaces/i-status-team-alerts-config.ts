/** The `teamAlerts` part of `status.yml` (F50, design appendix §B). */
export interface IStatusTeamAlertsConfig {
  /** The Slack webhook: a secret. */
  slackWebhook?: string;
  /** The addresses of the team. */
  email?: readonly string[];
}
