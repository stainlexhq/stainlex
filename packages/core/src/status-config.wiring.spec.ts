import { s3StoreVariables } from '@stainlex/monitor-runners';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { StatusConfigPart, statusConfigSchema } from '@stainlex/status';
import { describe, expect, it } from 'vitest';

import { createStainlexCore } from './core.module.js';
import { createStatusConfigReader } from './status-config.wiring.js';

describe('createStatusConfigReader (F50, task 1739)', () => {
  it('checks a file against the schema that status schema prints', () => {
    const reader = createStatusConfigReader(createSourcePositionsModule().yamlSourceService);

    const { config, offParts, diagnostics } = reader.load({
      path: 'status.yml',
      bytes: new TextEncoder().encode(
        'publicUrl: https://status.example.com\npublishTo: ./page\nnope: 1\n',
      ),
      directory: '/work',
      environment: {},
    });

    expect(config).toEqual({
      publicUrl: 'https://status.example.com',
      publishTo: './page',
      trustedProxies: 0,
    });
    expect(offParts).toEqual([StatusConfigPart.admin]);
    expect(diagnostics.map(({ message }) => message.split('.')[0])).toEqual([
      'adminUrl is missing',
      'nope is not a setting of status',
    ]);
  });

  it('names the variables of each store in the schema, as the S3 clients read them', () => {
    const { properties } = statusConfigSchema as {
      properties: Record<string, { title?: string }>;
    };
    const stores = { publishTo: 'page', backupTo: 'backup', monitorHistory: 'monitorHistory' };
    for (const [key, role] of Object.entries(stores)) {
      const set = s3StoreVariables[role as keyof typeof s3StoreVariables];
      for (const name of [set.endpoint, set.accessKeyId, set.secretAccessKey, set.region]) {
        expect(properties[key]?.title).toMatch(new RegExp(`${name}(?:,|$)`));
      }
    }
  });

  it('tells two providers apart by the variables the S3 clients read', async () => {
    const { statusConfigService } = await createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    }).loadStatus();
    const readFaults = (environment: Readonly<Record<string, string>>): string[] =>
      statusConfigService
        .load({
          path: 'status.yml',
          bytes: new TextEncoder().encode(
            'publicUrl: https://status.example.com\nadminUrl: https://admin.example.net\npublishTo: s3://acme\nbackupTo: s3://acme/backup\nmonitorHistory: s3://acme/history\n',
          ),
          directory: '/work',
          environment,
        })
        .diagnostics.map(({ code }) => code);

    expect(readFaults({})).toHaveLength(2);
    expect(readFaults({ STAINLEX_STATUS_S3_ENDPOINT: 'https://r2.example.com' })).toEqual([]);
    expect(
      readFaults({
        STAINLEX_STATUS_BACKUP_S3_ENDPOINT: 'https://r2.example.com',
        STAINLEX_MONITOR_S3_ENDPOINT: 'https://r2.example.com',
      }),
    ).toEqual([]);
  });
});
