import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { ExitCode } from '../../apps/cli/src/enums/exit-code.enum.js';
import { parseCommandLineOnly } from '../../apps/cli/src/services/cli-program.parse-only.spec-support.js';
import {
  createConformanceModule,
  ScriptedAction,
  type IScriptedServerHandle,
} from '../../packages/conformance/src/index.js';
import { diagnosticCatalogue } from '../../packages/diagnostics/src/index.js';
import { MonitorRunnerTarget } from '../../packages/monitor/src/index.js';
import { runCli, testTimeoutMs } from './e2e-support.js';

/**
 * The monitor agent guide (F48 acceptance 6, M13 task 972): every command line in `docs/agents/monitor.md` parses
 * against the real program, the guide names every `Monitor/*` code, and its first check runs.
 */

const guidePath = fileURLToPath(new URL('../../docs/agents/monitor.md', import.meta.url));
const migrationGuidePath = fileURLToPath(
  new URL('../../wiki/04-migration/runscope-migration-guide.md', import.meta.url),
);
const serverlessPagePath = fileURLToPath(
  new URL('../../docs/agents/monitor-serverless.md', import.meta.url),
);
const stepsPagePath = fileURLToPath(new URL('../../docs/agents/monitor-steps.md', import.meta.url));
const historyPagePath = fileURLToPath(
  new URL('../../docs/agents/monitor-history-alerts-conditions.md', import.meta.url),
);
const heartbeatGuidePath = fileURLToPath(
  new URL('../../docs/cli/guides/monitor-heartbeat.md', import.meta.url),
);
const guide = readFileSync(guidePath, 'utf8');
const heartbeatGuide = readFileSync(heartbeatGuidePath, 'utf8');
const stepsPage = readFileSync(stepsPagePath, 'utf8');
const historyPage = readFileSync(historyPagePath, 'utf8');
const serverlessPage = readFileSync(serverlessPagePath, 'utf8');
const migrationGuide = readFileSync(migrationGuidePath, 'utf8');
const { scriptedServer } = createConformanceModule(
  createSourcePositionsModule().yamlSourceService,
  {
    run: () => Promise.reject(new Error('this spec runs no driver')),
  },
);
const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-monitor-guide-'));
let server: IScriptedServerHandle;

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

/** The bodies of a page's fenced blocks of one language, in order; the agent guide unless another page is given. */
function fencedBlocks(language: string, page: string = guide): string[] {
  const marker = '`'.repeat(3);
  const fence = new RegExp(`^${marker}${language}\\n([\\s\\S]*?)^${marker}$`, 'gmu');
  return [...page.matchAll(fence)].map((match) => match[1] ?? '');
}

/** Every `stainlex ...` line of a page's `sh` blocks, as its arguments with any `> file` redirect dropped. */
function guideCommandLines(page: string = guide): string[][] {
  return fencedBlocks('sh', page)
    .flatMap((block) => block.split('\n'))
    .filter((line) => line.startsWith('stainlex '))
    .map((line) =>
      line
        .replace(/\s>\s\S+$/u, '')
        .split(/\s+/u)
        .slice(1),
    );
}

describe('the monitor agent guide (F48, task 972)', () => {
  beforeAll(async () => {
    server = await scriptedServer.start([
      {
        method: 'GET',
        path: '/health',
        responses: [{ action: ScriptedAction.respond, status: 200, body: { status: 'ok' } }],
      },
      {
        method: 'POST',
        path: '/orders',
        responses: [{ action: ScriptedAction.respond, status: 201, body: { id: 'ord-7' } }],
      },
      {
        method: 'GET',
        path: '/orders/ord-7',
        responses: [
          { action: ScriptedAction.respond, status: 200, body: { id: 'ord-7', item: 'coffee' } },
        ],
      },
    ]);
  });

  afterAll(async () => {
    await server.stop();
  });

  it(
    'parses every stainlex command line in the guide against the real program',
    async () => {
      const lines = guideCommandLines();
      expect(lines.length).toBeGreaterThan(15);
      for (const args of lines) {
        const outcome = await parseCommandLineOnly(args, scratchDirectory);
        expect({ args, ...outcome }).toEqual({ args, exitCode: ExitCode.success, stderr: '' });
      }
    },
    testTimeoutMs,
  );

  it(
    'parses every stainlex command line in the Runscope migration guide against the real program',
    async () => {
      const lines = guideCommandLines(migrationGuide);
      expect(lines.length).toBeGreaterThanOrEqual(6);
      for (const args of lines) {
        const outcome = await parseCommandLineOnly(args, scratchDirectory);
        expect({ args, ...outcome }).toEqual({ args, exitCode: ExitCode.success, stderr: '' });
      }
    },
    testTimeoutMs,
  );

  it(
    'parses every stainlex command line in the serverless runner page against the real program',
    async () => {
      const lines = guideCommandLines(serverlessPage);
      expect(lines.length).toBeGreaterThanOrEqual(6);
      for (const args of lines) {
        const outcome = await parseCommandLineOnly(args, scratchDirectory);
        expect({ args, ...outcome }).toEqual({ args, exitCode: ExitCode.success, stderr: '' });
      }
    },
    testTimeoutMs,
  );

  it('names every Monitor diagnostic code', () => {
    const codes = diagnosticCatalogue
      .map((definition) => definition.code)
      .filter((code) => code.startsWith('Monitor/'));
    expect(codes.length).toBeGreaterThanOrEqual(19);
    const pages = `${guide}${serverlessPage}${stepsPage}${historyPage}`;
    const unnamed = codes.filter((code) => !pages.includes(`\`${code}\``));
    expect(unnamed).toEqual([]);
  });

  it('names no heartbeat provider as a default', () => {
    const providerHosts =
      /betterstack|better stack|healthchecks|hc-ping|cronitor|uptimerobot|deadmansnitch|pingdom/iu;
    const heartbeatSection = /## The heartbeat[\s\S]*?(?=\n## )/u.exec(historyPage)?.[0] ?? '';
    const urls = [...heartbeatGuide.matchAll(/https?:\/\/\S+/gu)].map((match) => match[0]);

    expect(heartbeatSection).not.toBe('');
    expect(heartbeatSection).not.toMatch(providerHosts);
    expect(heartbeatGuide).not.toMatch(providerHosts);
    expect(urls).toEqual([]);
    expect(heartbeatGuide).toContain('no default URL');
    expect(heartbeatSection).toContain('no default URL');
    expect(heartbeatGuide).toContain('{{env.HEARTBEAT_URL}}');
  });

  it('names every --target value', () => {
    const targets = Object.values(MonitorRunnerTarget);
    expect(targets).toContain('aws-lambda');
    const pages = `${guide}${serverlessPage}`;
    const unnamed = targets.filter(
      (target) => !pages.includes(`--target ${target}`) && !pages.includes(`--ci ${target}`),
    );
    expect(unnamed).toEqual([]);
  });

  it(
    "runs the guide's first check against the scripted server",
    async () => {
      const [firstCheck] = fencedBlocks('yaml');
      const checkDirectory = join(scratchDirectory, 'monitors');
      mkdirSync(checkDirectory, { recursive: true });
      writeFileSync(join(checkDirectory, 'health.monitor.yml'), firstCheck ?? '');
      vi.stubEnv('API_BASE_URL', server.origin);
      const outcome = await runCli(scratchDirectory, [
        '--format',
        'json',
        'monitor',
        'run',
        '--no-notify',
      ]);
      expect(outcome.exitCode).toBe(0);
      expect(JSON.parse(outcome.stdout)).toMatchObject({
        isFailing: false,
        checks: [{ name: 'health', status: 'passed' }],
      });
    },
    testTimeoutMs,
  );

  it(
    "runs the guide's check that creates and reads back, with the Bearer token of a variable",
    async () => {
      const roundTrip = fencedBlocks('yaml')[1] ?? '';
      const checkDirectory = join(scratchDirectory, 'round-trip');
      mkdirSync(checkDirectory, { recursive: true });
      writeFileSync(join(checkDirectory, 'order-round-trip.monitor.yml'), roundTrip);
      const outcome = await runCli(
        scratchDirectory,
        ['monitor', 'run', '--dir', checkDirectory, '--no-notify'],
        undefined,
        { API_BASE_URL: server.origin, API_TOKEN: 'token-of-the-guide' },
      );
      expect(outcome.stdout).toContain('1 of 1 checks passed');
      const calls = server
        .listRecordedRequests()
        .filter(({ headers }) => headers.authorization === 'Bearer token-of-the-guide');
      expect(calls.map(({ method, path }) => `${method} ${path}`)).toEqual([
        'POST /orders',
        'GET /orders/ord-7',
      ]);
      expect(JSON.parse(calls[0]?.body ?? '')).toEqual({ item: 'coffee', quantity: 2 });
    },
    testTimeoutMs,
  );
});
