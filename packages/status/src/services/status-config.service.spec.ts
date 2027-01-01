import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { Ajv } from 'ajv';
import { describe, expect, it } from 'vitest';

import { statusConfigValidatorOptions } from '../constants/status-config-parts.constant.js';
import { NewMemberRole } from '../enums/new-member-role.enum.js';
import { StatusConfigPart } from '../enums/status-config-part.enum.js';
import type { IPublishAddressRead } from '../interfaces/i-publish-address-read.js';
import type { IStatusConfig } from '../interfaces/i-status-config.js';
import type { IStatusConfigLoad } from '../interfaces/i-status-config-load.js';
import { statusConfigPartsSchema, statusConfigSchema } from '../schemas/status-config.schema.js';
import { createStatusConfigService } from '../status-config.wiring.js';

const ajv = new Ajv(statusConfigValidatorOptions);
const statusConfigService = createStatusConfigService(
  createSourcePositionsModule().yamlSourceService,
  {
    wholeFile: ajv.compile<IStatusConfig>(statusConfigSchema),
    rightParts: ajv.compile<IStatusConfig>(statusConfigPartsSchema),
  },
  { page: 'PAGE_ENDPOINT', backup: 'BACKUP_ENDPOINT', monitorHistory: 'HISTORY_ENDPOINT' },
);

const smallestFile = `publicUrl: https://status.example.com
adminUrl: https://status-admin.example.net
publishTo: s3://acme-status
`;

/** Every setting of Preview, from the design's appendix §B. */
const fullFile = `${smallestFile}backupTo: s3://acme-private/status
monitorHistory: s3://acme-monitor/history
heartbeatUrl: "{{env.STATUS_HEARTBEAT_URL}}"
trustedProxies: 1
signIn:
  google: { domain: example.com, clientId: google-app, clientSecret: "{{env.GOOGLE_CLIENT_SECRET}}" }
  github: { organisation: acme, team: on-call, clientId: github-app, clientSecret: "{{env.GITHUB_CLIENT_SECRET}}", newMembers: editor }
  microsoft: { tenantId: tenant-1, clientId: microsoft-app, clientSecret: "{{env.MICROSOFT_CLIENT_SECRET}}" }
  oidc: { name: Okta, issuer: https://acme.okta.example.com, clientId: okta-app, clientSecret: "{{env.OKTA_CLIENT_SECRET}}" }
  emailLink: true
email: { smtpUrl: "{{env.SMTP_URL}}", from: "Acme status <status@example.com>" }
teamAlerts: { slackWebhook: "{{env.STATUS_SLACK_WEBHOOK_URL}}", email: ["team@example.com"] }
`;

/** The same with the settings that Core adds (task 1785). */
const coreFile = fullFile
  .replace(
    'from: "Acme status <status@example.com>" }',
    'from: "Acme status <status@example.com>", replyTo: "help@example.com", perSecond: 25, perDay: 50000 }',
  )
  .concat('subscriberUrl: https://status-mail.example.net\n');

const fullEnvironment = {
  STATUS_HEARTBEAT_URL: 'https://heartbeat.example.com/1',
  GOOGLE_CLIENT_SECRET: 'google-value',
  GITHUB_CLIENT_SECRET: 'github-value',
  MICROSOFT_CLIENT_SECRET: 'microsoft-value',
  OKTA_CLIENT_SECRET: 'okta-value',
  SMTP_URL: 'smtps://mail.example.com',
  STATUS_SLACK_WEBHOOK_URL: 'https://slack.example.com/hook',
};

function load(
  text: string,
  environment: Readonly<Record<string, string | undefined>> = fullEnvironment,
): IStatusConfigLoad {
  return statusConfigService.load({
    path: 'status.yml',
    bytes: new TextEncoder().encode(text),
    directory: '/work',
    environment,
  });
}

function readPublishTo(text: string): IPublishAddressRead {
  return statusConfigService.readPublishTo({
    path: 'status.yml',
    bytes: new TextEncoder().encode(text),
  });
}

/** Each diagnostic as its code, line and key. */
function summarize({ diagnostics }: Pick<IStatusConfigLoad, 'diagnostics'>): string[] {
  return diagnostics.map(
    ({ code, location }) =>
      `${code} ${String(location.config?.line)} ${String(location.config?.keyPath)}`,
  );
}

/** Every setting of the full file, each with a way to put another value in its place. */
function listPlaces(): Array<readonly [string, (value: string) => string]> {
  const lines = coreFile.trimEnd().split('\n');
  return lines.flatMap((line, index) => {
    const put = (changed: string): string => lines.with(index, changed).join('\n');
    const whole = /^(\s*\w+:) /.exec(line)?.[1] ?? '';
    const inner = [...line.matchAll(/(\w+: )("[^"]*"|[^,{}[\] ]+)(?=[,\]} ])/g)];
    return [
      [whole, (value: string): string => put(`${whole} ${value}`)] as const,
      ...inner.map(
        ([text, name = '']) =>
          [
            `${whole} ${name}`,
            (value: string): string => put(line.replace(text, () => `${name}${value}`)),
          ] as const,
      ),
    ];
  });
}

describe('StatusConfigService.load (F50, task 1739)', () => {
  it('loads the smallest file', () => {
    expect(load(smallestFile, {})).toEqual({
      config: {
        publicUrl: 'https://status.example.com',
        adminUrl: 'https://status-admin.example.net',
        publishTo: 's3://acme-status',
        trustedProxies: 0,
      },
      offParts: [],
      diagnostics: [],
    });
  });

  it('loads every setting, with the value of each secret and the default role', () => {
    const { config, offParts, diagnostics } = load(fullFile);

    expect(diagnostics).toEqual([]);
    expect(offParts).toEqual([]);
    expect(config).toMatchObject({
      monitorHistory: ['s3://acme-monitor/history'],
      heartbeatUrl: 'https://heartbeat.example.com/1',
      trustedProxies: 1,
      signIn: {
        google: { clientSecret: 'google-value', newMembers: NewMemberRole.viewer },
        github: { team: 'on-call', newMembers: NewMemberRole.editor },
        oidc: { name: 'Okta', clientSecret: 'okta-value' },
        emailLink: true,
      },
      email: { smtpUrl: 'smtps://mail.example.com' },
      teamAlerts: { email: ['team@example.com'] },
    });
  });

  it('loads a file of Preview unchanged, and sends 10 messages a second', () => {
    const { config, diagnostics } = load(fullFile);

    expect(diagnostics).toEqual([]);
    expect(config.subscriberUrl).toBeUndefined();
    expect(config.email).toEqual({
      smtpUrl: 'smtps://mail.example.com',
      from: 'Acme status <status@example.com>',
      perSecond: 10,
    });
  });

  it('loads the settings for subscribers', () => {
    const { config, offParts, diagnostics } = load(coreFile);

    expect([diagnostics, offParts]).toEqual([[], []]);
    expect(config.subscriberUrl).toBe('https://status-mail.example.net');
    expect(config.email).toMatchObject({
      replyTo: 'help@example.com',
      perSecond: 25,
      perDay: 50_000,
    });
  });

  it('switches off sign-up by email when email is off, and nothing of the page', () => {
    const loaded = load(coreFile, { ...fullEnvironment, SMTP_URL: '' });

    expect(loaded.offParts).toContain(StatusConfigPart.subscriberSignUp);
    expect(loaded.config.subscriberUrl).toBeUndefined();
    expect(loaded.config.publishTo).toBe('s3://acme-status');
  });

  it('still knows where the links to leave lead while email is off', () => {
    const { config } = load(coreFile, { ...fullEnvironment, SMTP_URL: '' });
    expect(config.leaveUrl).toBe('https://status-mail.example.net');
    expect(load(coreFile).config.leaveUrl).toBeUndefined();
    const wrong = load(`${smallestFile}subscriberUrl: status-mail\n`);
    expect(wrong.config.leaveUrl).toBeUndefined();
  });

  it('names the line and key of an unknown setting', () => {
    const loaded = load(`${smallestFile}bakupTo: s3://acme-private\nsignIn:\n  gogle: {}\n`);

    expect(summarize(loaded)).toEqual([
      'Status/ConfigInvalid 4 bakupTo',
      'Status/ConfigInvalid 6 signIn.gogle',
    ]);
    expect(loaded.diagnostics[0]).toMatchObject({
      severity: DiagnosticSeverity.error,
      message: 'bakupTo is not a setting of status.yml. Correct the name, or remove it.',
    });
    expect(loaded.offParts).toEqual([]);
    expect(loaded.config.publishTo).toBe('s3://acme-status');
  });

  it('refuses the old role name reader, and names the roles that are allowed', () => {
    const loaded = load(fullFile.replace('newMembers: editor', 'newMembers: reader'));

    expect(summarize(loaded)).toEqual(['Status/ConfigInvalid 10 signIn.github.newMembers']);
    expect(loaded.diagnostics[0]?.message).toContain('Write viewer or editor.');
  });

  it('refuses a literal secret', () => {
    const secrets = [
      'literal-one',
      'literal-two',
      'literal-three',
      'smtp://me:literal@example.com',
    ];
    const loaded = load(`${smallestFile}heartbeatUrl: ${secrets[0]}
signIn:
  google: { domain: example.com, clientId: app, clientSecret: "${secrets[1]}" }
teamAlerts: { slackWebhook: "x{{env.STATUS_SLACK_WEBHOOK_URL}}${secrets[2]}" }
email: { smtpUrl: "${secrets[3]}", from: status@example.com }
`);

    expect(summarize(loaded)).toEqual([
      'Status/LiteralSecret 4 heartbeatUrl',
      'Status/LiteralSecret 6 signIn.google.clientSecret',
      'Status/LiteralSecret 8 email.smtpUrl',
      'Status/LiteralSecret 7 teamAlerts.slackWebhook',
    ]);
    const printed = JSON.stringify(loaded);
    expect(secrets.filter((secret) => printed.includes(secret))).toEqual([]);
  });

  it('repeats no value of a setting, whichever a secret was typed into by mistake', () => {
    const values = [
      ...['https://ada:sentinel@example.com/x', 's3://ada:sentinel@acme', 'ada:sentinel@acme'],
      ...['"sen tinel"', '["sen tinel"]', '{ secret: sentinel }'],
    ];
    const texts = listPlaces().flatMap(([name, put]) =>
      values.map((value) => [`${name} ${value}`, load(put(value))] as const),
    );
    const variables = Object.keys(fullEnvironment).map(
      (name) => [name, load(fullFile, { ...fullEnvironment, [name]: 'x sentinel' })] as const,
    );
    const repeated = [...texts, ...variables].flatMap(([name, { diagnostics }]) =>
      diagnostics
        .filter((diagnostic) => /sen ?tinel/.test(JSON.stringify(diagnostic)))
        .map(({ message }) => [name, message]),
    );

    expect(texts.length).toBeGreaterThan(150);
    expect(repeated).toEqual([]);
    // An address with a name and a password in it would be on the page, in alerts and in the log.
    const kept = texts.filter(([, { config }]) =>
      ['publicUrl', 'adminUrl', 'subscriberUrl', 'publishTo', 'backupTo', 'monitorHistory'].some(
        (key) => JSON.stringify(config[key as keyof IStatusConfig] ?? null).includes('ada:'),
      ),
    );
    expect(kept.map(([name]) => name)).toEqual([]);
  });

  it('switches off only the part whose secret is missing', () => {
    const loaded = load(fullFile, { ...fullEnvironment, GOOGLE_CLIENT_SECRET: undefined });

    expect(summarize(loaded)).toEqual(['Status/SecretMissing 9 signIn.google.clientSecret']);
    expect(loaded.diagnostics[0]?.message).toBe(
      'signIn.google.clientSecret reads the environment variable GOOGLE_CLIENT_SECRET, which is not set. This switches off sign-in with Google, and nothing else. Set GOOGLE_CLIENT_SECRET, or remove the setting.',
    );
    expect(loaded.offParts).toEqual([StatusConfigPart.googleSignIn]);
    const all = load(fullFile).config;
    expect(loaded.config).toEqual({ ...all, signIn: { ...all.signIn, google: undefined } });
  });

  it('counts an empty variable as missing and names what needs the part', () => {
    const loaded = load(fullFile, { ...fullEnvironment, SMTP_URL: '' });

    expect(summarize(loaded)).toEqual(['Status/SecretMissing 14 email.smtpUrl']);
    expect(loaded.offParts).toEqual([
      StatusConfigPart.emailLinkSignIn,
      StatusConfigPart.email,
      StatusConfigPart.emailAlerts,
    ]);
    expect(loaded.config.teamAlerts).toEqual({ slackWebhook: 'https://slack.example.com/hook' });
  });

  it('leaves every part without a secret on when no secret is set', () => {
    const { config, offParts } = load(fullFile, {});

    expect(config).toEqual({
      publicUrl: 'https://status.example.com',
      adminUrl: 'https://status-admin.example.net',
      publishTo: 's3://acme-status',
      backupTo: 's3://acme-private/status',
      monitorHistory: ['s3://acme-monitor/history'],
      trustedProxies: 1,
      signIn: {},
      teamAlerts: {},
    });
    expect(offParts).toHaveLength(9);
  });

  it.each([
    ['trustedProxies: many', 'trustedProxies', [StatusConfigPart.trustedProxies]],
    ['signIn: 5', 'signIn', []],
    ['backupTo: acme-private', 'backupTo', [StatusConfigPart.backup]],
    ['backupTo: "s3:/acme-private"', 'backupTo', [StatusConfigPart.backup]],
    ['heartbeatUrl: {{env.STATUS_HEARTBEAT_URL}}', 'heartbeatUrl', [StatusConfigPart.heartbeat]],
    ['signIn: { emailLink: true }', 'signIn.emailLink', [StatusConfigPart.emailLinkSignIn]],
    [
      'signIn: { github: { organisation: acme, clientId: "{{env.APP}}", clientSecret: "{{env.GITHUB_CLIENT_SECRET}}" } }',
      'signIn.github.clientId',
      [StatusConfigPart.githubSignIn],
    ],
    ...['perSecond: 0', 'perSecond: 2.5', 'perDay: 0', 'perDay: many', 'replyTo: 5'].map(
      (setting): [string, string, StatusConfigPart[]] => [
        `email: { smtpUrl: "{{env.SMTP_URL}}", from: a@example.com, ${setting} }`,
        `email.${setting.split(':')[0] ?? ''}`,
        [StatusConfigPart.email],
      ],
    ),
    [
      'subscriberUrl: https://status-mail.example.net',
      'subscriberUrl',
      [StatusConfigPart.subscriberSignUp],
    ],
    ['teamAlerts: { email: [team] }', 'teamAlerts.email[0]', [StatusConfigPart.emailAlerts]],
  ])('goes on without the wrong part of %s', (line, keyPath, offParts) => {
    const loaded = load(`${smallestFile}${line}\n`);

    expect(summarize(loaded)).toContain(`Status/ConfigInvalid 4 ${keyPath}`);
    expect(loaded.offParts).toEqual(offParts);
    expect(loaded.config.publishTo).toBe('s3://acme-status');
  });

  it('switches off a part that is written twice, never the last one written wins', () => {
    const loaded = load(`${smallestFile}backupTo: s3://one\nbackupTo: s3://two\n`);

    expect(summarize(loaded)).toEqual(['Status/ConfigInvalid 5 backupTo']);
    expect(loaded.config.backupTo).toBeUndefined();
  });

  it.each([
    ['https://status.example.com:8443', 'publicUrl'],
    ['https://STATUS-ADMIN.example.net', 'adminUrl'],
  ])('refuses sign-up at %s, on the host of %s', (address, key) => {
    const loaded = load(`publicUrl: https://status.example.com
adminUrl: https://status-admin.example.net
publishTo: s3://acme-status
email: { smtpUrl: "{{env.SMTP_URL}}", from: a@example.com }
subscriberUrl: ${address}
`);

    expect(summarize(loaded)).toContain('Status/HostsNotSeparate 5 subscriberUrl');
    expect(loaded.diagnostics.at(-1)?.message).toContain(`has the same host as ${key}.`);
    expect(loaded.offParts).toContain(StatusConfigPart.subscriberSignUp);
    expect(loaded.config.subscriberUrl).toBeUndefined();
    expect(loaded.config.adminUrl).toBe('https://status-admin.example.net');
  });

  it('refuses a page and an admin on one host with HostsNotSeparate', () => {
    const loaded = load(`publicUrl: https://status.example.com/page
adminUrl: https://STATUS.example.com:8443
publishTo: s3://acme-status
`);

    expect(summarize(loaded)).toEqual(['Status/HostsNotSeparate 2 adminUrl']);
    expect(loaded.offParts).toEqual([StatusConfigPart.admin]);
    expect(loaded.config).toEqual({
      publicUrl: 'https://status.example.com/page',
      publishTo: 's3://acme-status',
      trustedProxies: 0,
    });
  });

  it.each([
    ['http://localhost:8082', 'http://localhost:8080'],
    ['http://127.0.0.1:8082', 'http://127.0.0.1:8080'],
    ['http://[::1]:8082', 'http://[::1]:8080'],
  ])('takes a page %s and an admin %s, both on this machine', (publicUrl, adminUrl) => {
    const loaded = load(`publicUrl: ${publicUrl}\nadminUrl: ${adminUrl}\npublishTo: ./page\n`);

    expect(loaded.diagnostics).toEqual([]);
    expect(loaded.config).toMatchObject({ publicUrl, adminUrl });
  });

  it('refuses Google without a domain with SignInMethodInvalid, and that method only', () => {
    const loaded = load(fullFile.replace('domain: example.com, ', ''));

    expect(summarize(loaded)).toEqual(['Status/SignInMethodInvalid 9 signIn.google']);
    expect(loaded.offParts).toEqual([StatusConfigPart.googleSignIn]);
    expect(Object.keys(loaded.config.signIn ?? {})).toEqual([
      'github',
      'microsoft',
      'oidc',
      'emailLink',
    ]);
  });

  it('says what to write for a store with no scheme', () => {
    const { diagnostics } = readPublishTo('publishTo: acme-status\n');

    expect(diagnostics.map(({ message }) => message)).toEqual([
      'publishTo has the wrong form. This switches off publishing, and nothing else. Write ./acme-status for a folder, or s3://acme-status for a bucket.',
    ]);
  });

  it('never repeats a store address that could hold a key', () => {
    expect(JSON.stringify(readPublishTo('publishTo: s3://AKIAKEY:hush@acme\n'))).not.toMatch(
      /AKIAKEY|hush/,
    );
  });

  const r2 = 'https://account.r2.example.com';
  it.each([
    ['the page at R2, the rest at Amazon', { PAGE_ENDPOINT: r2 }],
    ['the page at Amazon, the rest at R2', { BACKUP_ENDPOINT: r2, HISTORY_ENDPOINT: r2 }],
  ])('takes one bucket name at two providers: %s', (_case, environment) => {
    const loaded = load(
      `${smallestFile}backupTo: s3://acme-status/backup\nmonitorHistory: s3://acme-status\n`,
      environment,
    );

    expect(loaded.diagnostics).toEqual([]);
  });

  it.each([
    [
      'one endpoint',
      { PAGE_ENDPOINT: r2, BACKUP_ENDPOINT: `${r2.toUpperCase()}/`, HISTORY_ENDPOINT: r2 },
    ],
    [
      'Amazon, once by name',
      { PAGE_ENDPOINT: 'https://s3.eu-west-1.amazonaws.com', BACKUP_ENDPOINT: '' },
    ],
  ])('refuses one bucket at one provider: %s', (_case, environment) => {
    const loaded = load(
      `${smallestFile}backupTo: s3://acme-status/backup\nmonitorHistory: s3://acme-status\n`,
      environment,
    );

    expect(summarize(loaded)).toEqual([
      'Status/HostsNotSeparate 4 backupTo',
      'Status/HostsNotSeparate 5 monitorHistory',
    ]);
  });

  it.each([
    ['s3://acme-status', 's3://acme-status'],
    ['s3://acme-status', 's3://acme-status/backup'],
    ['s3://acme-status/page/', 's3://acme-status//page/backup'],
    ['./page', './page/backup'],
    ['./page', './other/../page/backup'],
    ['./page', '/work/page/backup'],
    ['./Page', '.\\page\\backup'],
  ])('refuses a backup inside the public store', (publishTo, backupTo) => {
    const loaded = load(
      `${smallestFile.replace('s3://acme-status', publishTo)}backupTo: ${backupTo}\n`,
    );

    expect(summarize(loaded)).toEqual(['Status/HostsNotSeparate 4 backupTo']);
    expect(loaded.offParts).toEqual([StatusConfigPart.backup]);
    expect(loaded.config.publishTo).toBe(publishTo);
    expect(loaded.config.backupTo).toBeUndefined();
  });

  it.each([
    ['s3://acme-status', 's3://acme-status-private'],
    ['s3://acme/page', 's3://acme/page-backup'],
    ['s3://acme-status', 'gs://acme-status/backup'],
    ['./page', './backup'],
  ])('takes a public store %s beside a backup %s', (publishTo, backupTo) => {
    const loaded = load(
      `${smallestFile.replace('s3://acme-status', publishTo)}backupTo: ${backupTo}\n`,
    );

    expect(loaded.diagnostics).toEqual([]);
    expect(loaded.config.backupTo).toBe(backupTo);
  });

  it.each(['s3://acme-status/history', '[s3://acme-monitor, s3://acme-status/history]'])(
    'refuses a monitor history inside the public store',
    (monitorHistory) => {
      const loaded = load(`${smallestFile}monitorHistory: ${monitorHistory}\n`);

      expect(summarize(loaded)).toEqual(['Status/HostsNotSeparate 4 monitorHistory']);
      expect(loaded.offParts).toEqual([StatusConfigPart.monitorHistory]);
      expect(loaded.config.monitorHistory).toBeUndefined();
    },
  );

  it('keeps publishTo alone of a file that is not YAML', () => {
    const loaded = load(`${smallestFile}signIn: {\n`);

    expect(loaded.config).toEqual({ publishTo: 's3://acme-status', trustedProxies: 0 });
    expect(loaded.offParts).toHaveLength(Object.values(StatusConfigPart).length - 1);
    expect(loaded.diagnostics.map(({ code }) => code)).toEqual(['Status/ConfigInvalid']);
  });
});

describe('StatusConfigService.readPublishTo (F50, task 1739)', () => {
  it.each([
    [
      'an unknown key, a literal secret and no hosts',
      'publishTo: s3://acme-status\nheartbeatUrl: literal\nnope: 1\n',
    ],
    [
      'settings of another form',
      'publicUrl: 5\npublishTo: s3://acme-status\nsignIn: []\nemail: no\n',
    ],
    ['a backup inside it', 'publishTo: s3://acme-status\nbackupTo: s3://acme-status/backup\n'],
    ['another key written twice', 'email: {}\nemail: {}\npublishTo: s3://acme-status\n'],
    ['a bracket left open before it', 'signIn: { google: {\npublishTo: s3://acme-status\n'],
    ['a quote left open after it', 'publishTo: "s3://acme-status" # ours\r\nemail: "x\r\n'],
    ['a tab for an indent', 'signIn:\n\tgoogle: 1\npublishTo: s3://acme-status\n'],
  ])('reads publishTo alone from a file that is wrong elsewhere', (_fault, text) => {
    expect(readPublishTo(text)).toEqual({ publishTo: 's3://acme-status', diagnostics: [] });
  });

  it.each([
    ['is missing', 'publicUrl: https://status.example.com\n', 'Status/ConfigInvalid 1 '],
    ['has no scheme', '\npublishTo: acme-status\n', 'Status/ConfigInvalid 2 publishTo'],
    ['is written twice', 'publishTo: ./a\npublishTo: ./b\n', 'Status/ConfigInvalid 2 publishTo'],
    ['holds a key', 'publishTo: s3://id:key@acme\n', 'Status/ConfigInvalid 1 publishTo'],
    [
      'is wrong in a broken file',
      'email: {\npublishTo: acme\n',
      'Status/ConfigInvalid 2 publishTo',
    ],
    ['is twice in a broken file', 'email: {\npublishTo: ./a\npublishTo: ./b\n', null],
    ['is in a list', '- publishTo: ./a\n', 'Status/ConfigInvalid 1 '],
  ])('gives no address when publishTo %s', (_fault, text, expected) => {
    const read = readPublishTo(text);

    expect(read.publishTo).toBeNull();
    expect(read.diagnostics).toHaveLength(1);
    if (expected !== null) {
      expect(summarize(read)).toEqual([expected]);
    }
  });
});
