import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { CheckFileWriterService, MonitorRunnerTarget } from '@stainlex/monitor';
import { awsRegionVariable, s3StoreVariables } from '@stainlex/monitor-runners';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IHostUser, InitPlanService } from '@stainlex/status';
import { InMemoryPublishTarget } from '@stainlex/status/test-support/in-memory-publish-target';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createStainlexCore } from '../core.module.js';
import type { IStatusInitParts } from '../interfaces/i-status-init-parts.js';
import type { IStatusInitRequest } from '../interfaces/i-status-init-request.js';
import type { IStoreKey } from '../interfaces/i-store-key.js';
import { createStatusConfigReader } from '../status-config.wiring.js';
import { StatusInitService } from './status-init.service.js';

const composeTemplate = readFileSync(
  new URL('../../../status/templates/compose.yml', import.meta.url),
  'utf8',
);

const secret = "sec/ret+$HOME'7";

const storeKey: IStoreKey = {
  endpoint: 'abc.r2.example.com/acme-status/',
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: secret,
};

const request: IStatusInitRequest = {
  page: 'status.example.com',
  admin: 'status-admin.example.net',
  store: 's3://acme-status',
  askStoreKey: () => Promise.resolve(storeKey),
};

const localTry: IStatusInitRequest = {
  page: null,
  admin: null,
  store: './page',
  askStoreKey: null,
};

const writtenPaths = ['status.yml', 'compose.yml', '.env', 'monitors/status-page.monitor.yml'];

let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'status-init-'));
});

afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

/** The service over a real folder, with a store and an address that are right. */
function createService(
  changes: Partial<IStatusInitParts> = {},
  hostUser: IHostUser | null = null,
): StatusInitService {
  const fileWriterService = new CheckFileWriterService(folder);
  return new StatusInitService({
    initPlanService: new InitPlanService({
      composeTemplate,
      stainlexVersion: '0.5.1',
      storeKeyVariables: s3StoreVariables,
      regionVariable: awsRegionVariable,
      hostUser,
      checkRenderer: fileWriterService,
    }),
    initStoreCheckService: { check: () => Promise.resolve([]) },
    fileWriterService,
    storeVariables: {},
    openStore: () => new InMemoryPublishTarget(),
    ...changes,
  });
}

const read = (path: string): string => readFileSync(join(folder, path), 'utf8');

/** One written file, parsed. */
const parse = (path: string): unknown =>
  createSourcePositionsModule().yamlSourceService.parse(path, readFileSync(join(folder, path)))
    .data;

/** The variables of `.env`, as Compose reads single quotes. */
function readEnvironment(): Record<string, string> {
  return Object.fromEntries(
    read('.env')
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'))
      .map((line) => {
        const [name = '', ...value] = line.split('=');
        return [
          name,
          value
            .join('=')
            .replace(/^'|'$/g, '')
            .replaceAll(String.raw`\'`, "'"),
        ];
      }),
  );
}

describe('StatusInitService (F50, task 1771)', () => {
  it.each([request, { ...request, store: 'gs://acme/page' }, localTry])(
    'writes files that serve accepts unchanged',
    async (asked) => {
      const outcome = await createService().init(asked);
      const reader = createStatusConfigReader(createSourcePositionsModule().yamlSourceService);
      const { config, offParts, diagnostics } = reader.load({
        path: 'status.yml',
        bytes: readFileSync(join(folder, 'status.yml')),
        directory: folder,
        environment: readEnvironment(),
      });

      expect(outcome).toMatchObject({ writtenPaths, isFailing: false });
      expect(diagnostics).toEqual([]);
      expect(offParts).toEqual([]);
      expect(config.publishTo).toBe(asked.store);
      expect(config.publicUrl).toBe(outcome.publicUrl);
    },
  );

  it('overwrites no file that is there', async () => {
    writeFileSync(join(folder, '.env'), 'MINE=1\n');
    const askStoreKey = vi.fn(() => Promise.resolve(storeKey));

    await expect(createService().init({ ...request, askStoreKey })).rejects.toThrow(
      'Already here: .env.',
    );

    expect(askStoreKey).not.toHaveBeenCalled();
    expect(readdirSync(folder)).toEqual(['.env']);
    expect(read('.env')).toBe('MINE=1\n');
  });

  it('writes one trusted proxy', async () => {
    await createService().init(request);

    expect(parse('status.yml')).toHaveProperty('trustedProxies', 1);
  });

  it('puts the key in .env and nowhere else', async () => {
    const outcome = await createService().init(request);

    expect(readEnvironment()).toMatchObject({
      STAINLEX_STATUS_S3_ENDPOINT: 'https://abc.r2.example.com',
      STAINLEX_STATUS_S3_ACCESS_KEY_ID: 'AKIDEXAMPLE',
      STAINLEX_STATUS_S3_SECRET_ACCESS_KEY: secret,
    });
    const elsewhere = [
      ...writtenPaths.filter((path) => path !== '.env').map(read),
      JSON.stringify(outcome),
    ].join('\n');
    expect(elsewhere).not.toContain('AKIDEXAMPLE');
    expect(elsewhere).not.toContain('sec/ret');
  });

  it.runIf(process.platform !== 'win32')('lets only the owner read .env', async () => {
    await createService().init(request);

    expect(statSync(join(folder, '.env')).mode & 0o777).toBe(0o600);
  });

  it('writes a monitor check for the page', async () => {
    await createService().init(request);

    // `monitor init` loads every check of the folder, as the monitor of compose.yml does.
    const { diagnostics } = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
      startDirectory: folder,
    }).monitor.init({
      ci: MonitorRunnerTarget.github,
      checkDirectory: 'monitors',
      outputPath: 'workflow.yml',
    });
    // The workflow of a CI provider runs every five minutes; the monitor of compose.yml keeps to the minute.
    expect(diagnostics.map(({ code }) => code)).toEqual(['Monitor/ScheduleBelowRunnerMinimum']);
    expect(parse('monitors/status-page.monitor.yml')).toHaveProperty(
      'steps.0.request.url',
      'https://status.example.com/',
    );
  });

  it("writes the three sets of store variables, the page's own filled in", async () => {
    await createService({
      storeVariables: { STAINLEX_STATUS_BACKUP_S3_SECRET_ACCESS_KEY: 'other' },
    }).init(request);

    const environment = readEnvironment();
    const names = Object.values(s3StoreVariables).flatMap((set) => [
      set.endpoint,
      set.accessKeyId,
      set.secretAccessKey,
      set.region,
    ]);
    expect(Object.keys(environment)).toEqual(names);
    expect(names.map((name) => environment[name] !== '')).toEqual([
      ...[true, true, true, false],
      ...[false, false, false, false],
      ...[false, false, false, false],
    ]);
  });

  it('warns that a gs store leaves the laptop out', async () => {
    const askStoreKey = vi.fn(() => Promise.resolve(storeKey));
    const outcome = await createService().init({ ...request, store: 'gs://acme', askStoreKey });

    expect(outcome.diagnostics).toMatchObject([
      { code: 'Status/StoreOnlyFromGoogle', severity: DiagnosticSeverity.warning },
    ]);
    expect(outcome.writtenPaths).toEqual(writtenPaths);
    expect(askStoreKey).not.toHaveBeenCalled();
  });

  it("keeps the region that is set for the page's store", async () => {
    await createService({ storeVariables: { STAINLEX_STATUS_S3_REGION: 'eu-west-1' } }).init(
      request,
    );

    expect(readEnvironment()).toMatchObject({ STAINLEX_STATUS_S3_REGION: 'eu-west-1' });
    expect(readEnvironment()).not.toHaveProperty('AWS_REGION');
  });

  it('does not ask for a key that is set', async () => {
    const askStoreKey = vi.fn(() => Promise.resolve(storeKey));
    await createService({
      storeVariables: {
        AWS_REGION: 'eu-west-2',
        STAINLEX_STATUS_S3_ACCESS_KEY_ID: 'AKIDSET',
        STAINLEX_STATUS_S3_SECRET_ACCESS_KEY: 'set',
      },
    }).init({ ...request, askStoreKey });

    expect(askStoreKey).not.toHaveBeenCalled();
    expect(readEnvironment()).toMatchObject({
      AWS_REGION: 'eu-west-2',
      STAINLEX_STATUS_S3_ACCESS_KEY_ID: 'AKIDSET',
    });
  });

  it('writes nothing when half a key is given', async () => {
    const outcome = await createService().init({
      ...request,
      askStoreKey: () => Promise.resolve({ ...storeKey, secretAccessKey: '' }),
    });

    expect(outcome).toMatchObject({
      diagnostics: [{ code: 'Status/SecretMissing' }],
      isFailing: true,
      nextCommand: null,
    });
    expect(existsSync(join(folder, 'status.yml'))).toBe(false);
  });

  it('serves the folder of a try on this machine, and keeps the keys from the monitor', async () => {
    await createService().init(localTry);

    const compose: unknown = parse('compose.yml');
    expect(compose).toMatchObject({
      services: {
        status: {
          image: 'ghcr.io/stainlexhq/stainlex-status:0.5',
          env_file: ['.env'],
          volumes: ['./status.yml:/work/status.yml:ro', 'status-state:/state', './page:/work/page'],
        },
        monitor: { network_mode: 'service:proxy' },
        proxy: {
          ports: ['127.0.0.1:8480:8480', '127.0.0.1:8490:8490'],
          volumes: ['proxy-data:/data', './page:/page:ro'],
        },
      },
    });
    expect(compose).not.toHaveProperty('services.monitor.env_file');
    expect(read('compose.yml')).not.toContain('__STAINLEX');
  });

  it.each([
    ['another user and a folder', { userId: 1001, groupId: 118 }, localTry, '1001:118'],
    ['the user of the image', { userId: 1000, groupId: 1000 }, localTry, undefined],
    ['no user that is known', null, localTry, undefined],
    ['another user and a store', { userId: 1001, groupId: 118 }, request, undefined],
  ])('writes who owns the folder of the page, with %s', async (_name, hostUser, asked, user) => {
    await createService({}, hostUser).init(asked);

    const compose = parse('compose.yml') as { services: { status: { user?: string } } };
    expect(compose.services.status.user).toBe(user);
    expect(read('compose.yml')).not.toContain('__STAINLEX');
  });

  it('lets nobody keep an answer that is not the page', async () => {
    await createService().init(localTry);

    const { configs } = parse('compose.yml') as { configs: { caddyfile: { content: string } } };
    const [, pageSite = ''] = configs.caddyfile.content.split('root * /page');
    expect(pageSite).toContain('header Cache-Control "public, max-age=30');
    expect(pageSite).toContain('  handle_errors {\n    header Cache-Control no-store\n  }\n');
  });

  it('publishes nothing but the admin when the page is in a store', async () => {
    await createService().init(request);

    const compose: unknown = parse('compose.yml');
    const { configs } = compose as { configs: { caddyfile: { content: string } } };
    const { content } = configs.caddyfile;
    const site = 'https://status-admin.example.net {\n  reverse_proxy status:8080\n}\n';
    expect(content.endsWith(`# }\n${site}`)).toBe(true);
    // No proxy is trusted before somebody has named its addresses.
    const comments = content.slice(0, -site.length).trimEnd().split('\n');
    expect(comments.filter((line) => !line.startsWith('#'))).toEqual([]);
    expect(comments).toContain('#     trusted_proxies static 192.0.2.0/24');
    expect(compose).toHaveProperty('services.proxy.ports', ['80:80', '443:443', '443:443/udp']);
    expect(compose).not.toHaveProperty('services.monitor.network_mode');
  });
});
