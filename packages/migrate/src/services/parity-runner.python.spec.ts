import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { paritySuites } from '../constants/parity-runner.constant.js';
import { ParityCheckKind } from '../enums/parity-check-kind.enum.js';
import { WireRecordingUnavailableException } from '../exceptions/wire-recording-unavailable.exception.js';
import type { IParityCheckEnvironmentLease } from '../interfaces/i-parity-check-environment-lease.js';
import type { IParityCheckRequest } from '../interfaces/i-parity-check-request.js';
import { ParityRunnerService } from './parity-runner.service.js';
import { toCheckScopeResolver } from './parity-tree-environment.js';
import {
  BareNameToolchain,
  createParityRunnerParts,
  EmptyPythonSurfaceReader,
  ScriptedPythonProcessRunner,
  writeFiles,
} from './parity-runner.spec-support.js';

/** A Python SDK in a src layout with two baseline tests: the `tests` package marker and the client tests. */
const baselineFiles: Readonly<Record<string, string>> = {
  'src/acme/__init__.py': '',
  'tests/__init__.py': '',
  'tests/test_client.py': 'def test_z():\n    pass\n',
};

/** Files only the new SDK has, neither of them a baseline test: its nox sessions and a new resource's test. */
const headOnlyFiles: Readonly<Record<string, string>> = {
  'noxfile.py': 'import nox\n',
  'tests/api_resources/test_head_only.py': 'def test_y():\n    pass\n',
};

describe("ParityRunnerService, Python check 1's compile step (M7 parity round 2)", () => {
  let root: string;
  let request: IParityCheckRequest;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-parity-python-'));
    const writeTree = (name: string, files: Readonly<Record<string, string>>): string => {
      mkdirSync(join(root, name));
      writeFiles(join(root, name), files);
      return join(root, name);
    };
    request = {
      target: 'python',
      baselineDirectory: writeTree('baseline', baselineFiles),
      headDirectory: writeTree('head', { ...baselineFiles, ...headOnlyFiles }),
      specPath: 'scripted.yml',
      idempotencyHeader: null,
      writerCheck: null,
      testToolchain: null,
    };
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * A Python runner on the scripted runner and the production Python suite, which needs no venv.
   *
   * @param processRunner - the scripted runner.
   * @returns the service.
   */
  const createService = (processRunner: ScriptedPythonProcessRunner): ParityRunnerService =>
    new ParityRunnerService(
      createParityRunnerParts({
        processRunner,
        toolchain: new BareNameToolchain(),
        readers: [new EmptyPythonSurfaceReader()],
        suites: paritySuites.filter(({ target }) => target === 'python'),
      }),
    );

  it("lumaai-python-6360134a: judges only the baseline's tests in check 1's compile step: a head-only file's error fails nothing, a baseline test's error still does", async () => {
    const headOnlyRunner = new ScriptedPythonProcessRunner(null, null, Object.keys(headOnlyFiles));

    // Check 1's compile step passes, so the run reaches the baseline suite, which the scripted pytest stops.
    await expect(createService(headOnlyRunner).check(request)).rejects.toThrow(
      WireRecordingUnavailableException,
    );
    const pyrightRun = headOnlyRunner.requests.find(({ args }) => args.includes('--outputjson'));
    expect(pyrightRun?.args.slice(3)).toEqual([
      join(pyrightRun?.cwd ?? '', 'tests/__init__.py'),
      join(pyrightRun?.cwd ?? '', 'tests/test_client.py'),
    ]);

    const baselineTestRunner = new ScriptedPythonProcessRunner(
      null,
      null,
      [...Object.keys(headOnlyFiles), 'tests/test_client.py'],
      'noxfile.py',
    );
    expect(await createService(baselineTestRunner).check(request)).toEqual([
      {
        check: ParityCheckKind.compiledTests,
        subject: 'tests/test_client.py',
        detail:
          'it no longer compiles against the new SDK: Argument of type "Literal[\'a\']" cannot be assigned to parameter "x"',
      },
    ]);
  });

  it("type-checks with the check environment's pyright, never one on PATH, and releases the environment (M18 task 1357)", async () => {
    const processRunner = new ScriptedPythonProcessRunner(null, null, []);
    const leases: string[] = [];
    let releases = 0;
    const parts = createParityRunnerParts({
      processRunner,
      toolchain: new BareNameToolchain(),
      readers: [new EmptyPythonSurfaceReader()],
      suites: paritySuites.filter(({ target }) => target === 'python'),
    });
    const service = new ParityRunnerService({
      ...parts,
      checkEnvironments: {
        lease: (target, sdkPath): Promise<IParityCheckEnvironmentLease> => {
          leases.push(`${target} ${sdkPath}`);
          return Promise.resolve({
            environment: { pythonInterpreter: '/cache/venv/bin/python', pyright: '/cache/pyright' },
            release: (): Promise<void> => {
              releases += 1;
              return Promise.resolve();
            },
          });
        },
      },
    });

    // Check 1's compile step passes, so the run reaches the baseline suite, which the scripted pytest stops.
    await expect(service.check(request)).rejects.toThrow(WireRecordingUnavailableException);

    const pyrightRuns = processRunner.requests.filter(({ args }) => args.includes('--outputjson'));
    expect(pyrightRuns.length).toBeGreaterThan(0);
    for (const { command, args } of pyrightRuns) {
      expect(command).toBe('/cache/pyright');
      expect(args.slice(0, 3)).toEqual(['--outputjson', '--pythonpath', '/cache/venv/bin/python']);
    }
    expect(leases).toEqual([`python ${request.headDirectory}`]);
    expect(releases).toBe(1);
  });

  it("raises, and never checks the whole project, when check 1's compile step is given no baseline test (M7 parity round 3, task 637 review low 2)", async () => {
    const [pythonSuite] = paritySuites.filter(({ target }) => target === 'python');
    const resolveScope =
      pythonSuite === undefined
        ? undefined
        : toCheckScopeResolver({ inheritedPythonPath: null }, pythonSuite);
    const testFile = 'tests/test_client.py';

    await expect(resolveScope?.(request.baselineDirectory, [])).rejects.toThrow(
      WireRecordingUnavailableException,
    );
    const scope = await resolveScope?.(request.baselineDirectory, [testFile]);
    expect(scope?.extraArgs.at(-1)).toBe(join(request.baselineDirectory, testFile));
  });

  it('GO1: a baseline test whose pyright error the baseline SDK has too is no check 1 finding (Python shares the compile step)', async () => {
    const everyTreeRunner = new ScriptedPythonProcessRunner(null, null, ['tests/test_client.py']);

    // Check 1's compile step passes, so the run reaches the baseline suite, which the scripted pytest stops.
    await expect(createService(everyTreeRunner).check(request)).rejects.toThrow(
      WireRecordingUnavailableException,
    );
  });
});
