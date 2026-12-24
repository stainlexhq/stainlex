import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { SpecPointerService } from '@stainlex/openapi';
import { YamlSourceService } from '@stainlex/source-positions';
import type { IToolchain } from '@stainlex/writer-kit';
import { DiagnosticSeverity } from '@stainlex/diagnostics';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { maxRedirects } from '../constants/monitor-defaults.constant.js';
import { slackMaxRetries } from '../constants/slack-delivery.constant.js';
import { MonitorBundleTarget } from '../enums/monitor-bundle-target.enum.js';
import type { IMonitorApiModel } from '../interfaces/i-monitor-api-model.js';
import type { IMonitorBundleOutcome } from '../interfaces/i-monitor-bundle-outcome.js';
import type { IMonitorDataModule } from '../interfaces/i-monitor-data-module.js';
import { createMonitorBundleService } from '../monitor-bundle.wiring.js';
import { AjvCompilingValidatorSource } from './ajv-compiling.validator-source.js';
import { BundleSizeService } from './bundle-size.service.js';
import { writeMonitorDirectory } from './check-file-loader.spec-support.js';
import { NodeMonitorFileSource } from './node.monitor-file-source.js';
import { buildCardsApiModel } from './operation-model.spec-support.js';

/** A check with one absolute request, two retries and a Slack webhook. */
const plainCheck = `name: plain
retries: 2
slack: { webhook: '{{env.SLACK_WEBHOOK}}' }
steps:
  - request:
      method: GET
      url: https://api.example.com/health
      headers:
        authorization: 'Bearer {{env.API_TOKEN}}'
  - pause: 1s
`;

/** A check whose one step has a `before` script. */
const scriptedCheck = `name: scripted
steps:
  - name: sign
    request: { method: GET, url: https://api.example.com/sign }
    scripts:
      before: |
        variables.set('a', '1');
`;

/** A check that validates a cards response against the spec. */
const schemaCheck = `name: cards
steps:
  - request: { method: GET, path: /cards/c1 }
    assert:
      - matchesSchema: true
`;

/** A check whose request joins a `path`: `prod` gives a base URL, `staging` does not, so only `staging` reads the model. */
const pathCheck = `name: paths
environment: prod
steps:
  - request: { method: GET, path: /cards/c1 }
`;

/** An environments file whose `staging` has no base URL. */
const environmentsFile = `environments:
  prod: { baseUrl: https://api.example.com }
  staging: {}
`;

/** A `config.yml` with an email channel and a PagerDuty channel, each secret only an `{{env.NAME}}` reference. */
const channelsSettings = `channels:
  mail:
    email: { smtp: '{{env.SMTP_URL}}', from: monitor@example.com, to: [oncall@example.com] }
  pager:
    pagerduty: { routingKey: '{{env.PD_ROUTING_KEY}}' }
`;

/** A check holding a literal secret, which the loader only warns about. */
const literalSecretCheck = `name: leaky
steps:
  - request:
      method: GET
      url: https://api.example.com/a
      headers:
        authorization: 'Bearer sk_live_51HcRzHJzJ3eYpQwXq8AbCdEfGhIjKlMnOp'
`;

/** The fields of a fake ELF header that the Deno check reads. */
interface IElfHeaderFields {
  /** `e_machine`: `0x3E` for x86-64. */
  machine: number;
  /** `EI_OSABI`: 0 System V, 3 Linux, 9 FreeBSD. */
  osAbi?: number;
  /** `e_type`: 2 an executable, 3 a shared object, 1 a relocatable file. */
  type?: number;
}

/**
 * The start of an ELF file: the magic, 64-bit, little-endian, version 1, then `EI_OSABI`, `e_type` and `e_machine`.
 *
 * @param fields - the fields that vary.
 */
function toElfHeader(fields: IElfHeaderFields): Buffer {
  const header = Buffer.alloc(64);
  header.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, fields.osAbi ?? 0], 0);
  header.writeUInt16LE(fields.type ?? 2, 16);
  header.writeUInt16LE(fields.machine, 18);
  return header;
}

/** A toolchain that finds Deno at a path. */
function toToolchain(denoBinary: string): IToolchain {
  return { resolve: (): string => denoBinary };
}

/** Reports a fixed size for every path on disk, so a size refusal needs no large bundle. */
class FixedSizeService extends BundleSizeService {
  constructor(private readonly bytes: number) {
    super();
  }

  override measurePaths(): number {
    return this.bytes;
  }
}

/** The fake runtimes, Deno and cache every bundle here copies. */
interface IBundleInputs {
  runtimeDirectory: string;
  denoDirectory: string;
  toolchain: IToolchain;
}

/** One bundle call: its output directory and what it returned. */
interface IBundleRun {
  outputDirectory: string;
  outcome: IMonitorBundleOutcome;
}

/** Options of {@link runBundle}. */
interface IBundleRunOptions {
  target: MonitorBundleTarget;
  checks: Readonly<Record<string, string>>;
  apiModel?: IMonitorApiModel | null;
  sizeService?: BundleSizeService;
  outputDirectory?: string;
  inputs?: Partial<IBundleInputs>;
}

const scratch = mkdtempSync(join(tmpdir(), 'stainlex-bundle-'));
let inputs: IBundleInputs;
let cardsApiModel: IMonitorApiModel;
let runCount = 0;

beforeAll(async () => {
  const runtimeDirectory = join(scratch, 'runtime');
  for (const target of Object.values(MonitorBundleTarget)) {
    mkdirSync(join(runtimeDirectory, target), { recursive: true });
    writeFileSync(
      join(runtimeDirectory, target, 'index.mjs'),
      `export const runtime = '${target}';\n`,
    );
  }
  const denoBinary = join(scratch, 'deno');
  writeFileSync(denoBinary, toElfHeader({ machine: 0x3e }));
  const denoDirectory = join(scratch, 'deno-dir');
  mkdirSync(join(denoDirectory, 'npm'), { recursive: true });
  writeFileSync(join(denoDirectory, 'npm', 'registry.json'), '{}');
  inputs = {
    runtimeDirectory,
    denoDirectory,
    toolchain: toToolchain(denoBinary),
  };
  cardsApiModel = await buildCardsApiModel();
});

/** Bundles a new check directory into a new (or the given) output directory. */
async function runBundle(options: IBundleRunOptions): Promise<IBundleRun> {
  runCount += 1;
  const outputDirectory = options.outputDirectory ?? join(scratch, `out-${runCount}`);
  const service = createMonitorBundleService(
    {
      yamlSourceService: new YamlSourceService(),
      fileSource: new NodeMonitorFileSource(),
      validatorSource: new AjvCompilingValidatorSource(),
      loadApiModel: { load: () => Promise.resolve(options.apiModel ?? null) },
      specPointerService: new SpecPointerService(),
      generatorVersion: '1.2.3',
    },
    options.sizeService ?? new BundleSizeService(),
  );
  const outcome = await service.bundle({
    target: options.target,
    checkDirectory: writeMonitorDirectory(options.checks),
    outputDirectory,
    buildSource: {
      startDirectory: scratch,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
    },
    ...inputs,
    ...options.inputs,
  });
  return { outputDirectory, outcome };
}

/** Every file under a directory, relative and `/`-separated, sorted. */
function listFiles(directory: string): string[] {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      join(entry.parentPath, entry.name)
        .slice(directory.length + 1)
        .replaceAll('\\', '/'),
    )
    .sort();
}

/** Narrows an imported data module. */
function isDataModule(value: unknown): value is IMonitorDataModule {
  return typeof value === 'object' && value !== null && 'files' in value && 'target' in value;
}

/** Imports a bundle's data module. */
async function importDataModule(path: string): Promise<IMonitorDataModule> {
  const imported: unknown = await import(pathToFileURL(path).href);
  if (!isDataModule(imported)) {
    throw new Error(`${path} is not a data module`);
  }
  return imported;
}

/** The codes of an outcome's diagnostics. */
function codesOf(outcome: IMonitorBundleOutcome): string[] {
  return outcome.diagnostics.map(({ code }) => code);
}

describe('MonitorBundleService (F48, M16 task 1011)', () => {
  it('writes a Lambda bundle with the runtime, the data module and the summary', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.awsLambda,
      checks: { 'plain.monitor.yml': plainCheck, 'environments.yml': 'environments: {}\n' },
    });

    expect(outcome.isFailing).toBe(false);
    expect(listFiles(outputDirectory)).toEqual([
      'bundle-summary.json',
      'function/index.mjs',
      'function/monitor-data.mjs',
    ]);
    expect(readFileSync(join(outputDirectory, 'function', 'index.mjs'), 'utf8')).toBe(
      "export const runtime = 'aws-lambda';\n",
    );
    const data = await importDataModule(join(outputDirectory, 'function', 'monitor-data.mjs'));
    expect(data.target).toBe(MonitorBundleTarget.awsLambda);
    expect(data.cliVersion).toBe('1.2.3');
    expect(data.files.map(({ path }) => path)).toEqual([
      'monitors/environments.yml',
      'monitors/plain.monitor.yml',
    ]);
    expect(data.files[1]?.text).toBe(plainCheck);
    expect(data.apiModel).toBeNull();
    expect(data.hasScripts).toBe(false);
    expect(outcome.summary).toMatchObject({
      checks: 1,
      files: 2,
      scripts: 0,
      steps: 2,
      validators: 3,
    });
  });

  it('counts the worst-case requests: each attempt with its redirects, plus each Slack webhook with its retries', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: { 'plain.monitor.yml': plainCheck },
    });

    // One request step, three attempts, each following up to maxRedirects; one webhook with its 429 retries.
    expect(outcome.summary?.worstCaseRequests).toBe(
      1 * 3 * (maxRedirects + 1) + (slackMaxRetries + 1),
    );
    const summaryText = readFileSync(join(outputDirectory, 'bundle-summary.json'), 'utf8');
    const summary: unknown = JSON.parse(summaryText);
    expect(typeof summary === 'object' && summary !== null ? Object.keys(summary) : []).toEqual([
      'checks',
      'files',
      'scripts',
      'steps',
      'target',
      'unzippedBytes',
      'validators',
      'worstCaseRequests',
    ]);
    expect(listFiles(outputDirectory)).toEqual([
      'bundle-summary.json',
      'index.mjs',
      'monitor-data.mjs',
    ]);
  });

  it('refuses a script for cloudflare-workers and writes nothing', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: { 'scripted.monitor.yml': scriptedCheck },
    });

    expect(outcome.isFailing).toBe(true);
    expect(codesOf(outcome)).toEqual(['Monitor/BundleScriptUnsupported']);
    expect(outcome.diagnostics[0]?.message).toMatch(
      /scripted\.monitor\.yml.*step 1 \("sign"\).*before/,
    );
    expect(outcome.writtenPaths).toEqual([]);
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it('writes a layer only when a check has a script', async () => {
    const scripted = await runBundle({
      target: MonitorBundleTarget.awsLambda,
      checks: { 'scripted.monitor.yml': scriptedCheck },
    });
    const plain = await runBundle({
      target: MonitorBundleTarget.awsLambda,
      checks: { 'plain.monitor.yml': plainCheck },
    });

    expect(listFiles(scripted.outputDirectory)).toEqual([
      'bundle-summary.json',
      'function/index.mjs',
      'function/monitor-data.mjs',
      'layer/bin/deno',
      'layer/deno-dir/npm/registry.json',
      'layer/sandbox/runscope-shim.ts',
    ]);
    expect(readFileSync(join(scripted.outputDirectory, 'layer', 'bin', 'deno'))).toEqual(
      toElfHeader({ machine: 0x3e }),
    );
    const data = await importDataModule(
      join(scripted.outputDirectory, 'function', 'monitor-data.mjs'),
    );
    expect(data.hasScripts).toBe(true);
    expect(scripted.outcome.summary?.scripts).toBe(1);
    expect(existsSync(join(plain.outputDirectory, 'layer'))).toBe(false);
  });

  it('refuses a bundle over 250 MB with BundleTooLarge', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.awsLambda,
      checks: { 'scripted.monitor.yml': scriptedCheck },
      sizeService: new FixedSizeService(250 * 1024 * 1024 + 1),
    });

    expect(codesOf(outcome)).toEqual(['Monitor/BundleTooLarge']);
    expect(outcome.diagnostics[0]?.message).toContain('250 MiB');
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it('refuses a Workers bundle over 64 MiB with BundleTooLarge', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: { 'plain.monitor.yml': plainCheck },
      sizeService: new FixedSizeService(64 * 1024 * 1024),
    });

    expect(codesOf(outcome)).toEqual(['Monitor/BundleTooLarge']);
    expect(outcome.diagnostics[0]?.message).toContain('64 MiB');
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it('stops on a check-file Error', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.awsLambda,
      checks: { 'plain.monitor.yml': plainCheck, 'broken.monitor.yml': 'name: broken\n' },
    });

    expect(outcome.isFailing).toBe(true);
    expect(codesOf(outcome)).toContain('Monitor/CheckFileInvalid');
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it('refuses a non-empty output directory', async () => {
    const outputDirectory = join(scratch, 'occupied');
    mkdirSync(outputDirectory);
    writeFileSync(join(outputDirectory, 'keep.txt'), 'mine');

    const { outcome } = await runBundle({
      target: MonitorBundleTarget.awsLambda,
      checks: { 'plain.monitor.yml': plainCheck },
      outputDirectory,
    });

    expect(codesOf(outcome)).toEqual(['Monitor/ImportTargetExists']);
    expect(listFiles(outputDirectory)).toEqual(['keep.txt']);
  });

  it('writes the same bytes on two runs', async () => {
    const options: IBundleRunOptions = {
      target: MonitorBundleTarget.awsLambda,
      checks: { 'cards.monitor.yml': schemaCheck, 'scripted.monitor.yml': scriptedCheck },
      apiModel: cardsApiModel,
    };
    const first = await runBundle(options);
    const second = await runBundle(options);

    const files = listFiles(first.outputDirectory);
    expect(listFiles(second.outputDirectory)).toEqual(files);
    for (const file of files) {
      const bytes = readFileSync(join(first.outputDirectory, file));
      expect(bytes.equals(readFileSync(join(second.outputDirectory, file))), file).toBe(true);
      expect(bytes.includes('\r'), file).toBe(false);
    }
  });

  it('carries the SDK-model snapshot and a validator per response schema when a check matches a schema', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: { 'cards.monitor.yml': schemaCheck },
      apiModel: cardsApiModel,
    });

    const data = await importDataModule(join(outputDirectory, 'monitor-data.mjs'));
    expect(data.apiModel?.openapiVersion).toBe(cardsApiModel.spec.openapiVersion);
    expect(data.apiModel?.document.servers).toEqual(cardsApiModel.spec.document.servers);
    expect(outcome.summary?.validators).toBeGreaterThan(3);
  });

  it('refuses a bundle whose checks need the SDK model when it cannot be built', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.awsLambda,
      checks: { 'cards.monitor.yml': schemaCheck },
      apiModel: null,
    });

    expect(codesOf(outcome)).toEqual(['Monitor/ApiModelUnavailable']);
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it('refuses a Deno that is not a Linux x86-64 executable (PE, aarch64, FreeBSD, not an executable) and writes nothing', async () => {
    const windowsDeno = join(scratch, 'deno.exe');
    writeFileSync(windowsDeno, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(62)]));
    const armDeno = join(scratch, 'deno-arm64');
    writeFileSync(armDeno, toElfHeader({ machine: 0xb7 }));
    const freeBsdDeno = join(scratch, 'deno-freebsd');
    writeFileSync(freeBsdDeno, toElfHeader({ machine: 0x3e, osAbi: 9 }));
    const objectDeno = join(scratch, 'deno.o');
    writeFileSync(objectDeno, toElfHeader({ machine: 0x3e, type: 1 }));

    const runs = await Promise.all(
      [windowsDeno, armDeno, freeBsdDeno, objectDeno].map((denoBinary) =>
        runBundle({
          target: MonitorBundleTarget.awsLambda,
          checks: { 'scripted.monitor.yml': scriptedCheck },
          inputs: { toolchain: toToolchain(denoBinary) },
        }),
      ),
    );

    for (const { outcome, outputDirectory } of runs) {
      expect(codesOf(outcome)).toEqual(['Monitor/BundleScriptUnsupported']);
      expect(outcome.diagnostics[0]?.message).toMatch(/Linux x86-64.*STAINLEX_TOOLCHAIN_DENO/);
      expect(existsSync(outputDirectory)).toBe(false);
    }
  });

  it('accepts a Linux x86-64 ELF Deno', async () => {
    const { outcome } = await runBundle({
      target: MonitorBundleTarget.awsLambda,
      checks: { 'scripted.monitor.yml': scriptedCheck },
    });

    expect(outcome.isFailing).toBe(false);
    expect(outcome.writtenPaths.some((path) => path.endsWith('layer/bin/deno'))).toBe(true);
  });

  it('refuses a literal secret as an Error and writes nothing', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: { 'leaky.monitor.yml': literalSecretCheck },
    });

    expect(outcome.isFailing).toBe(true);
    const literal = outcome.diagnostics.find(({ code }) => code === 'Monitor/LiteralSecret');
    expect(literal?.severity).toBe(DiagnosticSeverity.error);
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it('carries the SDK model for a check that reads it only under another environment', async () => {
    const built = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: { 'paths.monitor.yml': pathCheck, 'environments.yml': environmentsFile },
      apiModel: cardsApiModel,
    });
    const unavailable = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: { 'paths.monitor.yml': pathCheck, 'environments.yml': environmentsFile },
      apiModel: null,
    });

    const data = await importDataModule(join(built.outputDirectory, 'monitor-data.mjs'));
    expect(data.apiModel).not.toBeNull();
    expect(data.apiModel?.openapiVersion).toBe(cardsApiModel.spec.openapiVersion);
    expect(unavailable.outcome.isFailing).toBe(false);
  });

  it('refuses a path check with no environments file and no spec, as monitor run would skip it', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: {
        'paths.monitor.yml': 'name: paths\nsteps:\n  - request: { method: GET, path: /cards/c1 }\n',
      },
      apiModel: null,
    });

    expect(codesOf(outcome)).toEqual(['Monitor/ApiModelUnavailable']);
    expect(outcome.diagnostics[0]?.message).toContain('"paths"');
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it('refuses a check naming an environment only the SDK model knows when the model cannot be built', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: {
        'sandbox.monitor.yml': `name: sandbox
environment: sandbox
steps:
  - request: { method: GET, url: https://api.example.com/a }
`,
        'environments.yml': environmentsFile,
      },
      apiModel: null,
    });

    expect(codesOf(outcome)).toEqual(['Monitor/ApiModelUnavailable']);
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it('refuses a missing prebuilt runtime with BundleRuntimeMissing and writes nothing', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: { 'plain.monitor.yml': plainCheck },
      inputs: { runtimeDirectory: join(scratch, 'no-runtime') },
    });

    expect(codesOf(outcome)).toEqual(['Monitor/BundleRuntimeMissing']);
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it('refuses a scripted Lambda bundle with no seeded DENO_DIR, naming STAINLEX_DENO_DIR', async () => {
    const emptyDenoDirectory = join(scratch, 'empty-deno-dir');
    mkdirSync(emptyDenoDirectory);

    const runs = await Promise.all(
      [join(scratch, 'no-deno-dir'), emptyDenoDirectory].map((denoDirectory) =>
        runBundle({
          target: MonitorBundleTarget.awsLambda,
          checks: { 'scripted.monitor.yml': scriptedCheck },
          inputs: { denoDirectory },
        }),
      ),
    );

    for (const { outcome, outputDirectory } of runs) {
      expect(codesOf(outcome)).toEqual(['Monitor/BundleScriptUnsupported']);
      expect(outcome.diagnostics[0]?.message).toMatch(/stainlex monitor setup.*STAINLEX_DENO_DIR/);
      expect(existsSync(outputDirectory)).toBe(false);
    }
  });

  it('refuses a scripted Lambda bundle when no Deno is found, naming STAINLEX_TOOLCHAIN_DENO', async () => {
    const notFound: IToolchain = {
      resolve: (): string => {
        throw new Error('Deno was not found.');
      },
    };

    const runs = await Promise.all(
      [notFound, toToolchain(join(scratch, 'no-such-deno'))].map((toolchain) =>
        runBundle({
          target: MonitorBundleTarget.awsLambda,
          checks: { 'scripted.monitor.yml': scriptedCheck },
          inputs: { toolchain },
        }),
      ),
    );

    for (const { outcome, outputDirectory } of runs) {
      expect(codesOf(outcome)).toEqual(['Monitor/BundleScriptUnsupported']);
      expect(outcome.diagnostics[0]?.message).toMatch(
        /stainlex monitor setup --platform linux-x64.*STAINLEX_TOOLCHAIN_DENO/,
      );
      expect(existsSync(outputDirectory)).toBe(false);
    }
  });

  it('refuses an email channel for cloudflare-workers and writes nothing', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.cloudflareWorkers,
      checks: { 'plain.monitor.yml': plainCheck, 'config.yml': channelsSettings },
    });

    expect(outcome.isFailing).toBe(true);
    expect(codesOf(outcome)).toEqual(['Monitor/BundleChannelUnsupported']);
    expect(outcome.diagnostics[0]?.message).toMatch(/channel "mail" is an email channel/);
    expect(outcome.writtenPaths).toEqual([]);
    expect(existsSync(outputDirectory)).toBe(false);
  });

  it('copies config.yml into a Lambda bundle with its pre-compiled validator', async () => {
    const { outputDirectory, outcome } = await runBundle({
      target: MonitorBundleTarget.awsLambda,
      checks: { 'plain.monitor.yml': plainCheck, 'config.yml': channelsSettings },
    });

    expect(outcome.isFailing).toBe(false);
    const data = await importDataModule(join(outputDirectory, 'function', 'monitor-data.mjs'));
    expect(data.files.map(({ path }) => path)).toEqual([
      'monitors/config.yml',
      'monitors/plain.monitor.yml',
    ]);
    expect(data.files[0]?.text).toBe(channelsSettings);
    expect(outcome.summary).toMatchObject({ files: 2, validators: 4 });
  });

  it('writes no secret value into any deploy file', async () => {
    const sentinel = 'sentinel-secret-9f3a';
    vi.stubEnv('SMTP_URL', `smtp://user:${sentinel}@mail.example.com`);
    vi.stubEnv('PD_ROUTING_KEY', sentinel);
    const { outputDirectory } = await runBundle({
      target: MonitorBundleTarget.awsLambda,
      checks: { 'plain.monitor.yml': plainCheck, 'config.yml': channelsSettings },
    });
    vi.unstubAllEnvs();

    for (const path of listFiles(outputDirectory)) {
      expect(readFileSync(join(outputDirectory, path), 'utf8')).not.toContain(sentinel);
    }
  });
});
