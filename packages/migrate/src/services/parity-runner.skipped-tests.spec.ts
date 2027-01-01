import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { diagnosticCatalogue, DiagnosticCollector } from '@stainlex/diagnostics';
import { GoSurfaceReader } from '@stainlex/surface';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ParityCheckKind } from '../enums/parity-check-kind.enum.js';
import { ParityCheckStatus } from '../enums/parity-check-status.enum.js';
import type { IParityFixtureRequest } from '../interfaces/i-parity-fixture-request.js';
import { ParityRunnerService } from './parity-runner.service.js';
import {
  commitRepository,
  createParityRunnerParts,
  offlineGoSuite,
  parityTestTimeoutMs,
  writeFiles,
} from './parity-runner.spec-support.js';
import { switchOnSkippedTests } from './parity-skipped-tests.js';
import { skippedTestRules } from '../constants/skipped-test-rules.constant.js';
import { InheritingProcessRunner, InstalledWireToolchain } from './wire-recording.spec-support.js';

/** A scripted Go client whose `Create` sends one body. */
const toClient = (body: string): string => `package sdk

import (
	"net/http"
	"strings"
)

// Create creates a record.
func Create(baseURL string) error {
	res, err := http.Post(baseURL+"/v1/records", "application/json", strings.NewReader("${body}"))
	if err != nil {
		return err
	}
	return res.Body.Close()
}
`;

/** The line a generated mock test opens with under `disable_mock_tests`. */
const skipLine = '\tt.Skip("Mock server tests are disabled")\n';

/** A baseline's test file: a mock test that is skipped, and one skipped for a reason of its own. */
const toTest = (mockTestBody: string): string => `package sdk

import (
	"os"
	"testing"
)

func TestCreate(t *testing.T) {
${skipLine}${mockTestBody}}

func TestOther(t *testing.T) {
	t.Skip("needs a device")
}
`;

/** A mock test's body that sends a request. */
const sendingBody =
  '\tif err := Create(os.Getenv("TEST_API_BASE_URL")); err != nil {\n\t\tt.Fatal(err)\n\t}\n';

/** A mock test's body that sends nothing. */
const silentBody = '\t_ = os.Args\n';

describe('ParityRunnerService.recordSkippedTests (F46, T3)', () => {
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-parity-skipped-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Builds the runner on the developer's Go. */
  const createService = (): ParityRunnerService => {
    const processRunner = new InheritingProcessRunner();
    const toolchain = new InstalledWireToolchain(null);
    return new ParityRunnerService(
      createParityRunnerParts({
        processRunner,
        toolchain,
        readers: [new GoSurfaceReader(toolchain, processRunner)],
        suites: [offlineGoSuite],
      }),
    );
  };

  /**
   * Writes a baseline repository and a new SDK, and builds the request that compares them.
   *
   * @param name - names both trees and the result.
   * @param test - the baseline's test file.
   * @param headBody - what the new SDK's `Create` sends; the baseline's sends `{}`.
   */
  const createRequest = (name: string, test: string, headBody: string): IParityFixtureRequest => {
    const trees = ['baseline', 'head'].map((side) => join(root, `${name}-${side}`));
    const [repositoryPath = '', headDirectory = ''] = trees;
    for (const [directory, body] of [
      [repositoryPath, '{}'],
      [headDirectory, headBody],
    ] as const) {
      mkdirSync(directory);
      writeFiles(directory, {
        'go.mod': 'module example.com/sdk\n\ngo 1.22\n',
        'client.go': toClient(body),
        'client_test.go': test,
      });
    }
    commitRepository(repositoryPath, 'v1.0.0');
    return {
      fixture: name,
      target: 'go',
      repositoryPath,
      baselineRef: 'refs/tags/v1.0.0',
      headDirectory,
      specPath: 'scripted.yml',
      idempotencyHeader: null,
      writerCheck: null,
      testToolchain: null,
      resultPath: join(root, `${name}-result.json`),
      collector: new DiagnosticCollector(diagnosticCatalogue),
    };
  };

  it(
    "compares what the baseline's skipped tests send, names how many requests, and leaves the repository as it is",
    async () => {
      const test = toTest(sendingBody);
      const request = createRequest('same', test, '{}');

      const result = await createService().recordSkippedTests(request);

      expect(result).toMatchObject({ baselineRequestCount: 1, differences: [], hasParity: true });
      expect(JSON.parse(readFileSync(request.resultPath, 'utf8'))).toEqual(result);
      expect(readFileSync(join(request.repositoryPath, 'client_test.go'), 'utf8')).toBe(test);
    },
    parityTestTimeoutMs,
  );

  it(
    'finds a request the new SDK sends otherwise',
    async () => {
      const request = createRequest('changed', toTest(sendingBody), '[]');

      const result = await createService().recordSkippedTests(request);

      expect(result.hasParity).toBe(false);
      expect(result.differences.map(({ check, subject }) => [check, subject])).toEqual([
        [ParityCheckKind.wire, 'POST /v1/records'],
      ]);
    },
    parityTestTimeoutMs,
  );

  it(
    'leaves the three checks on the tests as the baseline has them, skipped',
    async () => {
      const result = await createService().run(createRequest('run', toTest(sendingBody), '[]'));

      expect(result.checks.map(({ status }) => status)).toEqual([
        ParityCheckStatus.passed,
        ParityCheckStatus.passed,
        ParityCheckStatus.notRun,
      ]);
      expect(result).not.toHaveProperty('baselineRequestCount');
    },
    parityTestTimeoutMs,
  );

  it(
    'refuses a recording of no request, and a baseline that skips no mock test, instead of passing',
    async () => {
      const service = createService();

      await expect(
        service.recordSkippedTests(createRequest('silent', toTest(silentBody), '{}')),
      ).rejects.toThrow('they were switched on and sent no request');
      await expect(
        service.recordSkippedTests(
          createRequest('unskipped', toTest(sendingBody).replace(skipLine, ''), '{}'),
        ),
      ).rejects.toThrow('the baseline holds no test its generator skipped');
    },
    parityTestTimeoutMs,
  );

  it("switches on jest's skipped endpoint tests, and no other skip", async () => {
    const rule = skippedTestRules.find(({ target }) => target === 'typescript');
    if (rule === undefined) {
      throw new Error('TypeScript has no skip rule');
    }
    const skipped = "describe('x', () => {\n  test.skip('create', async () => {});\n});\n";
    const paths = ['tests/api-resources/cards.test.ts', 'tests/lib/stream.test.ts'];
    const directory = join(root, 'jest');
    writeFiles(directory, Object.fromEntries(paths.map((path) => [path, skipped])));
    const files = paths.map((path) => ({ path, bytes: Buffer.from(skipped) }));

    const switched = await switchOnSkippedTests(directory, files, rule);

    expect(switched.map(({ bytes }) => bytes.toString())).toEqual([
      skipped.replace('test.skip(', 'test('),
      skipped,
    ]);
    expect(paths.map((path) => readFileSync(join(directory, path), 'utf8'))).toEqual(
      switched.map(({ bytes }) => bytes.toString()),
    );
  });
});
