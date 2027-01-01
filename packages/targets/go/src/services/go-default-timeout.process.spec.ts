import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { listUnformattedGoFiles } from '../../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../../tools/seed-go-modules.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import { runGoOffline } from '../../test/go-process.js';
import { createGoModule } from '../go.module.js';

const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));
const toolchain = new ToolchainService(new EnvService());
const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };

/** A spec with one plain call, whose server is slow in the test below. */
const reportsSpec = `openapi: 3.0.3
info: { title: Reports API, version: 1.0.0 }
paths:
  /report:
    get:
      operationId: getReport
      responses:
        '200':
          description: The report.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Report' }
components:
  schemas:
    Report:
      type: object
      required: [id]
      properties:
        id: { type: string }
`;

/**
 * The config under the stainlex edition, with a client timeout short enough to wait for.
 *
 * @param isV2 - whether the SDK is on the v2 surface.
 * @returns the config.
 */
const toReportsConfig = (isV2: boolean): string => `organization: { name: reportco }
client_settings: { default_timeout: 400 }
environments:
  production: https://api.reports.invalid
resources:
  reports:
    models: { report: Report }
    methods:
      retrieve: get /report
targets:
  go: { package_name: reportco, edition: go.2027-01-01, options: { go_module_path_override: example.invalid/reportco-go, enable_v2: ${String(isV2)} } }
`;

/**
 * The SDK's Go test. The server answers the headers at once and ends the body after 1.2 s, three times
 * the client's default, so a call the default limits fails and any other succeeds.
 */
const reportsGoTest = `package reportco_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"example.invalid/reportco-go"
	"example.invalid/reportco-go/option"
)

func TestDefaultTimeout(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte("{\\"id\\":"))
		w.(http.Flusher).Flush()
		time.Sleep(1200 * time.Millisecond)
		_, _ = w.Write([]byte("\\"r\\"}"))
	}))
	defer server.Close()
	ctx := context.Background()
	client := reportco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))

	if _, err := client.Reports.Get(ctx); !errors.Is(err, context.DeadlineExceeded) {
		t.Errorf("a call with no timeout of its own: got %v, want the default timeout", err)
	}
	for name, timeout := range map[string]time.Duration{"longer": time.Minute, "none": 0} {
		if report, err := client.Reports.Get(ctx, option.WithRequestTimeout(timeout)); err != nil || report.ID != "r" {
			t.Errorf("a call with its own timeout (%s): got %v", name, err)
		}
	}
	own := reportco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0), option.WithRequestTimeout(time.Minute))
	if _, err := own.Reports.Get(ctx); err != nil {
		t.Errorf("a client with its own timeout: got %v", err)
	}
	var raw *http.Response
	if err := client.Get(ctx, "report", nil, &raw); err != nil {
		t.Fatalf("a raw response: got %v", err)
	}
	defer raw.Body.Close()
	if body, err := io.ReadAll(raw.Body); err != nil || string(body) != "{\\"id\\":\\"r\\"}" {
		t.Errorf("a body the caller reads outlives the default: got %q, %v", body, err)
	}
}

func TestDefaultTimeoutLeavesTheRetryWaitAlone(t *testing.T) {
	requests := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		requests++
		if requests == 1 {
			w.Header().Set("Retry-After-Ms", "900")
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte("{\\"id\\":\\"r\\"}"))
	}))
	defer server.Close()
	client := reportco.NewClient(option.WithBaseURL(server.URL + "/"))
	if _, err := client.Reports.Get(context.Background()); err != nil || requests != 2 {
		t.Errorf("a wait longer than the default: got %v after %d requests", err, requests)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	requests = 0
	if _, err := client.Reports.Get(ctx); !errors.Is(err, context.DeadlineExceeded) || requests != 1 {
		t.Errorf("the caller's context still ends the wait: got %v after %d requests", err, requests)
	}
}
`;

describe('the default request timeout of go.2027-01-01 (F20 acceptance 4)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-default-timeout-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it.each([
    { surface: 'v1', isV2: false },
    { surface: 'v2', isV2: true },
  ])(
    'f20-acceptance-4 ($surface): ends a slow call, and leaves a raw response, a retry wait, a longer timeout and a timeout of 0 alone',
    { timeout: goColdBuildTimeoutMs },
    async ({ surface, isV2 }) => {
      requireGoModuleCache(repositoryRoot);
      const fixtureDirectory = join(root, `${surface}-fixture`);
      mkdirSync(fixtureDirectory);
      writeFileSync(join(fixtureDirectory, 'openapi.yml'), reportsSpec);
      writeFileSync(join(fixtureDirectory, 'stainless.yml'), toReportsConfig(isV2));
      const model = await buildFixtureModel(fixtureDirectory, ['go']);

      // The client's 400 ms is written, so it is no longer reported as not written.
      const { shapes, warnings } = goWriter.inspect(model);
      expect(shapes).toEqual([]);
      expect(warnings.map(({ code }) => code)).not.toContain('Unsupported/BehaviourNotWritten');
      const directory = join(root, surface);
      for (const file of await goWriter.write(model, context)) {
        mkdirSync(dirname(join(directory, file.path)), { recursive: true });
        writeFileSync(join(directory, file.path), file.content);
      }
      writeFileSync(join(directory, 'default_timeout_test.go'), reportsGoTest);

      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );
});
