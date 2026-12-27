import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ModelNamingService } from '@stainlex/sdk-model';
import { GoNamingService, GoSourceService } from '@stainlex/target-go/naming';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { runGoOffline } from '../../../go/test/go-process.js';
import { buildFixtureModel } from '../../../python/test/fixture-model.js';
import { buildCliWriteContext } from '../test-support/cli-write-context.spec-support.js';
import { CliClientOptionsService } from './cli-client-options.service.js';
import { CliRuntimeFilesService } from './cli-runtime-files.service.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const helperPath = 'internal/mocktest/mocktest.go';

/** A CLI with the one global flag the helper sets, which sends its first argument's body to its second. */
const stubCli = `package main

import (
	"fmt"
	"io"
	"net/http"
	"os"
)

func main() {
	baseURL, args := os.Args[2], os.Args[3:]
	input, _ := io.ReadAll(os.Stdin)
	address := baseURL
	switch args[0] {
	case "print":
		fmt.Println(baseURL)
		os.Exit(3)
	case "elsewhere":
		address = args[1]
	case "file":
		input, _ = os.ReadFile(args[1])
	}
	response, err := http.Post(address, "text/plain", io.NopCloser(io.MultiReader(bytesOf(input))))
	if err != nil || response.StatusCode != 200 {
		fmt.Println("no answer", err)
		os.Exit(1)
	}
}
`;

const stubReader = `package main

import "bytes"

func bytesOf(input []byte) *bytes.Reader { return bytes.NewReader(input) }
`;

/** Tests written as the generated ones are (task 809). */
const toStubTest = (modulePath: string): string => `package cmd

import (
	"testing"

	"${modulePath}/internal/mocktest"
)

func TestPasses(t *testing.T) {
	mocktest.Run(t, "send")
	mocktest.RunWithInput(t, "piped", "send")
	mocktest.Run(t, "file", mocktest.File(t))
}

func TestFails(t *testing.T) { mocktest.Run(t, "print") }

func TestElsewhere(t *testing.T) { mocktest.Run(t, "elsewhere", "http://api.example.invalid/v1") }

func TestElsewhereSecure(t *testing.T) { mocktest.Run(t, "elsewhere", "https://api.example.invalid/v1") }
`;

/** The helper the generated tests run the built CLI with, compiled and run offline (M10 task 802). */
describe('the mock-server test helper', () => {
  let moduleDirectory: string;
  let server: Server;
  let baseUrl: string;
  let bodies: string[];

  beforeAll(async () => {
    requireGoModuleCache(repositoryRoot);
    const context = buildCliWriteContext(
      await buildFixtureModel(join(repositoryRoot, 'test/fixtures/cli'), ['go', 'cli']),
    );
    const { binaryName, modulePath } = context.identity;
    const helper = new CliRuntimeFilesService(
      new GoSourceService(),
      new CliClientOptionsService(new GoNamingService(new ModelNamingService())),
    )
      .listFiles(context)
      .find(({ path }) => path === helperPath);
    moduleDirectory = mkdtempSync(join(tmpdir(), 'stainlex-cli-mocktest-'));
    const files: Readonly<Record<string, string>> = {
      'go.mod': `module ${modulePath}\n\ngo 1.25\n`,
      [helperPath]: helper?.content ?? '',
      [`cmd/${binaryName}/main.go`]: stubCli,
      [`cmd/${binaryName}/reader.go`]: stubReader,
      'pkg/cmd/orders_test.go': toStubTest(modulePath),
    };
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(moduleDirectory, path)), { recursive: true });
      writeFileSync(join(moduleDirectory, path), content);
    }
    server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk: Buffer) => (body += chunk.toString()));
      request.on('end', () => {
        bodies.push(body);
        response.end();
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  beforeEach(() => {
    bodies = [];
  });

  afterAll(() => {
    server.close();
    rmSync(moduleDirectory, { recursive: true, force: true });
  });

  /** Runs one of the stub tests, against the stub server by default. */
  const runTest = (name: string, address = baseUrl): Promise<string> =>
    runGoOffline(moduleDirectory, ['test', '-count=1', '-run', `^${name}$`, './pkg/cmd'], {
      TEST_API_BASE_URL: address,
    });

  it(
    'runs the CLI against the mock server, with arguments, input or a file',
    async () => {
      await runTest('TestPasses');

      expect(bodies).toEqual(['', 'piped', 'file contents\n']);
    },
    goColdBuildTimeoutMs,
  );

  it(
    'fails the test when the CLI fails',
    async () => {
      await expect(runTest('TestFails')).rejects.toMatchObject({
        stdout: expect.stringMatching(/\["print"\] failed: exit status 3/u) as string,
      });
    },
    goColdBuildTimeoutMs,
  );

  it(
    'says how to start a mock server when none answers, and looks at localhost:4010 by default',
    async () => {
      // Port 1 is reserved, so nothing listens there.
      await expect(runTest('TestPasses', 'http://127.0.0.1:1')).rejects.toMatchObject({
        stdout: expect.stringContaining(
          'no mock server answers at http://127.0.0.1:1: run ./scripts/test, which starts one, or set TEST_API_BASE_URL',
        ) as string,
      });
      await expect(runTest('TestFails', '')).rejects.toMatchObject({
        stdout: expect.stringContaining('http://localhost:4010') as string,
      });
    },
    goColdBuildTimeoutMs,
  );

  it.each([
    ['TestElsewhere', 'api.example.invalid'],
    ['TestElsewhereSecure', 'api.example.invalid:443'],
  ])(
    'refuses a call to any other host (%s)',
    async (name, host) => {
      await expect(runTest(name)).rejects.toMatchObject({
        stdout: expect.stringContaining(
          `the CLI called ${host}, which is not the mock server`,
        ) as string,
      });
      expect(bodies).toEqual([]);
    },
    goColdBuildTimeoutMs,
  );
});
