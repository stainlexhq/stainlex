import type { Options } from 'ajv';

import { StatusConfigPart } from '../enums/status-config-part.enum.js';
import type { IStatusConfigPartRule } from '../interfaces/i-status-config-part-rule.js';

/**
 * The Ajv options the two schemas of `status.yml` are compiled with: every error at once, the defaults filled in, and
 * the schema on each error, whose `description` says what was expected.
 */
export const statusConfigValidatorOptions: Options = {
  allErrors: true,
  allowUnionTypes: true,
  useDefaults: true,
  verbose: true,
};

/** Fills in what most parts have in common: optional, no secret, no need of another part. */
function buildRule(
  rule: Pick<IStatusConfigPartRule, 'part' | 'label' | 'path'> & Partial<IStatusConfigPartRule>,
): IStatusConfigPartRule {
  return { isRequired: false, secretPath: null, neededPart: null, ...rule };
}

/** A sign-in provider's rule: its secret is always `clientSecret`. */
function buildProviderRule(
  part: StatusConfigPart,
  key: string,
  provider: string,
): IStatusConfigPartRule {
  const path = ['signIn', key];
  const label = `sign-in with ${provider}`;
  return buildRule({ part, label, path, secretPath: [...path, 'clientSecret'] });
}

/** Every part of the status page, in the order of the file: the one table of what a fault switches off. */
export const statusConfigPartRules: readonly IStatusConfigPartRule[] = [
  buildRule({
    part: StatusConfigPart.publicAddress,
    label: 'the public address',
    path: ['publicUrl'],
    isRequired: true,
  }),
  buildRule({
    part: StatusConfigPart.admin,
    label: 'the admin',
    path: ['adminUrl'],
    isRequired: true,
  }),
  buildRule({
    part: StatusConfigPart.publishing,
    label: 'publishing',
    path: ['publishTo'],
    isRequired: true,
  }),
  buildRule({ part: StatusConfigPart.backup, label: 'backups', path: ['backupTo'] }),
  buildRule({
    part: StatusConfigPart.monitorHistory,
    label: 'reading the monitor',
    path: ['monitorHistory'],
  }),
  buildRule({
    part: StatusConfigPart.heartbeat,
    label: 'the heartbeat',
    path: ['heartbeatUrl'],
    secretPath: ['heartbeatUrl'],
  }),
  buildRule({
    part: StatusConfigPart.trustedProxies,
    label: 'trust in any proxy',
    path: ['trustedProxies'],
  }),
  buildProviderRule(StatusConfigPart.googleSignIn, 'google', 'Google'),
  buildProviderRule(StatusConfigPart.githubSignIn, 'github', 'GitHub'),
  buildProviderRule(StatusConfigPart.microsoftSignIn, 'microsoft', 'Microsoft'),
  buildProviderRule(StatusConfigPart.openIdConnectSignIn, 'oidc', 'OpenID Connect'),
  buildRule({
    part: StatusConfigPart.emailLinkSignIn,
    label: 'sign-in by email link',
    path: ['signIn', 'emailLink'],
    neededPart: StatusConfigPart.email,
  }),
  buildRule({
    part: StatusConfigPart.email,
    label: 'email',
    path: ['email'],
    secretPath: ['email', 'smtpUrl'],
  }),
  buildRule({
    part: StatusConfigPart.subscriberSignUp,
    label: 'sign-up by email',
    path: ['subscriberUrl'],
    neededPart: StatusConfigPart.email,
  }),
  buildRule({
    part: StatusConfigPart.slackAlerts,
    label: 'team alerts by Slack',
    path: ['teamAlerts', 'slackWebhook'],
    secretPath: ['teamAlerts', 'slackWebhook'],
  }),
  buildRule({
    part: StatusConfigPart.emailAlerts,
    label: 'team alerts by email',
    path: ['teamAlerts', 'email'],
    neededPart: StatusConfigPart.email,
  }),
];
