import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  checkEnvironmentLockName,
  conformanceLinkName,
  silentCheckEnvironmentListener,
} from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import type { IConformanceEnvironmentRequest } from '../interfaces/i-conformance-environment-request.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { devLock, FakeProcessRunner } from './python-check-environment.spec-support.js';
import { ToolchainService } from './toolchain.service.js';

/** The conformance environment outside a checkout (M18 task 1355 and its fix round 1), over a fake runner (P8). */
describe('PythonCheckEnvironmentService.prepareConformance (M18 task 1355)', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-python-conformance-environment-'));
  let cacheDirectory: string;
  let sdkPath: string;
  let purelib: string;
  let runner: FakeProcessRunner;
  let counter = 0;

  /** The service over the fake runner, with the cache directory `STAINLEX_CACHE_DIR` names. */
  function createService(): PythonCheckEnvironmentService {
    return new PythonCheckEnvironmentService({
      processRunner: runner,
      toolchainService: new ToolchainService(new EnvService()),
      cacheDirectory,
      timeoutMs: 1_000,
      listener: silentCheckEnvironmentListener,
    });
  }

  beforeEach(() => {
    counter += 1;
    const root = join(temporaryRoot, `run ${counter}`);
    cacheDirectory = join(root, 'cache');
    sdkPath = join(root, 'sdk');
    mkdirSync(sdkPath, { recursive: true });
    writeFileSync(join(sdkPath, 'pyproject.toml'), '[project]\nname = "acme"\n');
    writeFileSync(join(sdkPath, 'requirements-dev.lock'), devLock);
    purelib = join(root, 'site-packages');
    mkdirSync(purelib, { recursive: true });
    runner = new FakeProcessRunner(purelib);
    // Any executable file stands for uv: the fake runner never starts it.
    vi.stubEnv('STAINLEX_TOOLCHAIN_UV', process.execPath);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  /**
   * One conformance fixture outside a checkout: its root holds the SDK the build wrote.
   *
   * @param isOffline - whether `--offline` is on.
   * @param requirements - the leg's requirements over the lock; none for a leg on the lock's Pydantic.
   */
  function toConformanceRequest(
    isOffline: boolean,
    requirements: readonly string[] = [],
  ): IConformanceEnvironmentRequest {
    return {
      environment: { pythonVersion: '3.14', requirements, venvDirectoryName: '.venv' },
      sdkPath,
      fixtureRoot: join(sdkPath, '..', 'fixture'),
      isOffline,
    };
  }

  it('builds the environment outside a checkout', async () => {
    const service = createService();
    const request = toConformanceRequest(false);

    await service.prepareConformance(request);

    expect(runner.listSubcommands()).toEqual(['python', 'venv', 'pip', 'venv', '-I', '-I']);
    const [pythonList, shared, install, fixtureVenv] = runner.requests;
    const environmentDirectory = shared?.cwd ?? '';
    expect(environmentDirectory.startsWith(join(cacheDirectory, 'python-conformance'))).toBe(true);
    expect(pythonList?.args).toEqual(['python', 'list', '3.14', '--output-format', 'json']);
    // Online: the newest stable 3.14, which uv downloads.
    expect(shared?.args).toEqual([
      'venv',
      '--clear',
      '--python',
      '3.14.3',
      join(environmentDirectory, 'venv'),
    ]);
    // The SDK's dependencies, at the lock's versions: every pin is a constraint.
    const constraints = join(environmentDirectory, 'constraints-conformance.txt');
    expect(install?.args).toEqual([
      'pip',
      'install',
      '--python',
      expect.stringContaining(join(environmentDirectory, 'venv')),
      '-r',
      join(sdkPath, 'pyproject.toml'),
      '-c',
      constraints,
      '--compile-bytecode',
    ]);
    expect(readFileSync(constraints, 'utf8')).toBe(
      [
        'mypy==1.17.0',
        'nodeenv==1.10.0',
        'pydantic==2.12.5',
        'pyright==1.1.399',
        "pytest==8.4.2 ; python_full_version < '3.10'",
        'ruff==0.14.13',
        '',
      ].join('\n'),
    );
    // The fixture's own venv, offline, on the shared venv's Python, with the SDK linked in.
    expect(fixtureVenv?.args).toEqual(
      expect.arrayContaining([
        '--offline',
        '--no-python-downloads',
        join(request.fixtureRoot, '.venv'),
      ]),
    );
    expect(readFileSync(join(purelib, conformanceLinkName), 'utf8')).toBe(
      `import site; site.addsitedir(${JSON.stringify(purelib)})\n${join(sdkPath, 'src')}\n`,
    );
    expect(existsSync(join(environmentDirectory, 'ready'))).toBe(true);
    expect(existsSync(join(environmentDirectory, checkEnvironmentLockName))).toBe(false);

    runner.requests.length = 0;
    await service.prepareConformance(toConformanceRequest(true));

    expect(runner.listSubcommands()).toEqual(['venv', '-I', '-I']);
  });

  it("installs a leg on the other Pydantic major with its requirement in place of the lock's pin", async () => {
    await createService().prepareConformance(toConformanceRequest(false, ['pydantic<2']));

    const install = runner.requests[2]?.args ?? [];
    const constraints = install[install.indexOf('-c') + 1] ?? '';
    expect(install).toContain('pydantic<2');
    expect(readFileSync(constraints, 'utf8')).not.toContain('pydantic==');
    expect(readFileSync(constraints, 'utf8')).toContain('mypy==1.17.0');
  });

  it('keys the environment by the runtime leg and the lock', async () => {
    const service = createService();
    await service.prepareConformance(toConformanceRequest(false));
    const lockedEnvironment = runner.requests[1]?.cwd;
    runner.requests.length = 0;

    await service.prepareConformance(toConformanceRequest(false, ['pydantic<2']));
    const otherLeg = runner.requests[1]?.cwd;
    runner.requests.length = 0;
    writeFileSync(join(sdkPath, 'requirements-dev.lock'), devLock.replace('2.12.5', '2.12.4'));
    await service.prepareConformance(toConformanceRequest(false));

    expect(new Set([lockedEnvironment, otherLeg, runner.requests[1]?.cwd]).size).toBe(3);
  });

  it.each([
    {
      installed: 'only 3.14.0rc1 installed',
      pythonList: [
        { implementation: 'cpython', version: '3.14.3', path: null, variant: 'default' },
        {
          implementation: 'cpython',
          version: '3.14.0rc1',
          path: '/uv/cpython-3.14.0rc1/python',
          variant: 'default',
        },
      ],
      selected: '3.14.3',
    },
    {
      installed: 'a stable 3.14.2 and 3.14.0rc1 installed',
      pythonList: [
        { implementation: 'cpython', version: '3.14.3', path: null, variant: 'default' },
        {
          implementation: 'cpython',
          version: '3.14.0rc1',
          path: '/uv/cpython-3.14.0rc1/python',
          variant: 'default',
        },
        {
          implementation: 'cpython',
          version: '3.14.2',
          path: '/usr/bin/python3.14',
          variant: 'default',
        },
        {
          implementation: 'pypy',
          version: '3.14.9',
          path: '/usr/bin/pypy3.14',
          variant: 'default',
        },
      ],
      selected: '/usr/bin/python3.14',
    },
    {
      installed: 'only free-threaded and debug builds of a newer 3.14 installed',
      pythonList: [
        {
          implementation: 'cpython',
          version: '3.14.4',
          path: '/uv/314t/python',
          variant: 'freethreaded',
        },
        { implementation: 'cpython', version: '3.14.4', path: '/uv/314d/python', variant: 'debug' },
        { implementation: 'cpython', version: '3.14.3', path: null, variant: 'default' },
      ],
      selected: '3.14.3',
    },
  ])(
    'never picks a pre-release, free-threaded or debug interpreter: $installed',
    async ({ pythonList, selected }) => {
      runner.pythonList = pythonList;

      await createService().prepareConformance(toConformanceRequest(false));

      expect(runner.requests[1]?.args.slice(0, 4)).toEqual([
        'venv',
        '--clear',
        '--python',
        selected,
      ]);
    },
  );

  it('fails the install, creating no venv, when uv offers only a pre-release', async () => {
    runner.pythonList = [
      {
        implementation: 'cpython',
        version: '3.14.0rc1',
        path: '/uv/cpython-3.14.0rc1/python',
        variant: 'default',
      },
    ];

    const preparing = createService().prepareConformance(toConformanceRequest(false));

    await expect(preparing).rejects.toMatchObject({ isCacheCold: false });
    await expect(preparing).rejects.toThrow('uv offers no stable CPython 3.14');
    expect(runner.listSubcommands()).toEqual(['python']);
  });

  it('fails the install with the environment failure, creating no venv, when uv prints a list it cannot read', async () => {
    runner.pythonListOutput = 'warning: something changed';

    const preparing = createService().prepareConformance(toConformanceRequest(false));

    await expect(preparing).rejects.toThrow(CheckEnvironmentUnavailableException);
    await expect(preparing).rejects.toThrow('uv python list printed no list of interpreters');
    expect(runner.listSubcommands()).toEqual(['python']);
  });

  it('rebuilds a cached venv whose base Python is gone, and treats it as cold under --offline', async () => {
    const service = createService();
    await service.prepareConformance(toConformanceRequest(false));
    rmSync(runner.pythonHome, { recursive: true, force: true });
    runner.requests.length = 0;

    const offline = service.prepareConformance(toConformanceRequest(true));

    await expect(offline).rejects.toMatchObject({ isCacheCold: true });
    expect(runner.requests).toEqual([]);

    await service.prepareConformance(toConformanceRequest(false));

    expect(runner.listSubcommands()).toEqual(['python', 'venv', 'pip', 'venv', '-I', '-I']);
  });

  it('installs nothing under --offline with a cold cache, and says the cache is cold', async () => {
    const preparing = createService().prepareConformance(toConformanceRequest(true));

    await expect(preparing).rejects.toThrow(CheckEnvironmentUnavailableException);
    await expect(preparing).rejects.toMatchObject({ isCacheCold: true });
    expect(runner.requests).toEqual([]);
  });
});
