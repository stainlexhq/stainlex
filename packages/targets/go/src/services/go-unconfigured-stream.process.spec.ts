import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import type { IOutputFile } from '@stainlex/writer-kit';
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

/**
 * Two `text/event-stream` responses with no `streaming` block, as hypeman's `instances.logs` (a
 * `string` event) and `builds.events` (a `BuildEvent` event) have (kernel-hypeman-ebac6953
 * stainless.yml:106, 204; H:instance.go:129, build.go:83@8dd4897).
 */
const hostsSpec = `openapi: 3.0.3
info: { title: Hosts API, version: 1.0.0 }
paths:
  /instances/{id}/logs:
    get:
      operationId: getInstanceLogs
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
        - { name: tail, in: query, required: false, schema: { type: integer } }
      responses:
        '200':
          description: Log stream (SSE)
          content:
            text/event-stream:
              schema: { type: string }
  /builds/{id}/events:
    get:
      operationId: getBuildEvents
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: Event stream (SSE)
          content:
            text/event-stream:
              schema: { $ref: '#/components/schemas/BuildEvent' }
components:
  schemas:
    BuildEvent:
      type: object
      required: [type]
      properties:
        type: { type: string }
`;

/** The hosts config on v2, with no `streaming` block. */
const hostsConfig = `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  instances:
    methods:
      logs: get /instances/{id}/logs
  builds:
    models: { build_event: BuildEvent }
    methods:
      events: get /builds/{id}/events
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go, enable_v2: true } }
`;

/** The SDK's Go test: each stream reads its events. */
const hostsGoTest = `package hostco_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/hostco-go"
	"example.invalid/hostco-go/option"
)

func TestUnconfiguredStreams(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Accept") != "text/event-stream" {
			t.Errorf("accept %q", r.Header.Get("Accept"))
		}
		w.Header().Set("Content-Type", "text/event-stream")
		if r.URL.Path == "/builds/b/events" {
			_, _ = w.Write([]byte("data: {\\"type\\":\\"done\\"}\\n\\n"))
			return
		}
		_, _ = w.Write([]byte("data: \\"line\\"\\n\\n"))
	}))
	defer server.Close()
	client := hostco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	logs := client.Instances.LogsStreaming(context.Background(), "i", hostco.InstanceLogsParams{Tail: hostco.Int(1)})
	if !logs.Next() || logs.Current() != "line" {
		t.Fatalf("logs %q %v", logs.Current(), logs.Err())
	}
	events := client.Builds.EventsStreaming(context.Background(), "b")
	if !events.Next() || events.Current().Type != "done" {
		t.Fatalf("events %#v %v", events.Current(), events.Err())
	}
}
`;

/**
 * Writes files under a directory.
 *
 * @param directory - the root.
 * @param files - the files.
 */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const file of files) {
    mkdirSync(dirname(join(directory, file.path)), { recursive: true });
    writeFileSync(join(directory, file.path), file.content);
  }
}

describe('an event stream with no streaming block on the v2 Go surface (M7 task 639, GH1)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;
  let model: ISdkModel;
  let files: readonly IOutputFile[];

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-unconfigured-stream-'));
    writeFileSync(join(root, 'openapi.yml'), hostsSpec);
    writeFileSync(join(root, 'stainless.yml'), hostsConfig);
    model = await buildFixtureModel(root, ['go']);
    files = goWriter.inspect(model).shapes.length === 0 ? await goWriter.write(model, context) : [];
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * A written file's content.
   *
   * @param path - its path.
   * @returns its content, or `''`.
   */
  function readFile(path: string): string {
    return files.find((file) => file.path === path)?.content ?? '';
  }

  it('GH1 InstanceService#LogsStreaming: streams an event-stream response with no block, as H writes LogsStreaming and EventsStreaming', () => {
    expect(readFile('instance.go')).toContain(
      'func (r *InstanceService) LogsStreaming(ctx context.Context, id string, query InstanceLogsParams, opts ...option.RequestOption) (stream *ssestream.Stream[string]) {',
    );
    expect(readFile('instance.go')).not.toContain('func (r *InstanceService) Logs(');
    expect(readFile('build.go')).toContain(
      'func (r *BuildService) EventsStreaming(ctx context.Context, id string, opts ...option.RequestOption) (stream *ssestream.Stream[BuildEvent]) {',
    );
  });

  it(
    'GH1: the SDK with unconfigured streams vets and reads each stream (gofmt, go vet, go test)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      const directory = join(root, 'sdk');
      writeTree(directory, files);
      writeFileSync(join(directory, 'unconfigured_stream_test.go'), hostsGoTest);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );
});
