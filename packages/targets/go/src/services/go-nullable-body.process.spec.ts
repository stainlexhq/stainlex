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
 * A JSON body that is a nullable reference to a model the config declares, as Honcho's session list
 * bodies are `anyOf: [$ref SessionGet, null]` (honcho openapi.json, stainless.yml:25@9be4f05). The
 * SDK model spreads its fields, as honcho-python-core does (F19), and no other use names the model.
 */
const sessionsSpec = `openapi: 3.1.0
info: { title: Sessions API, version: 1.0.0 }
paths:
  /sessions/list:
    post:
      operationId: listSessions
      requestBody:
        content:
          application/json:
            schema:
              description: Filtering options for the sessions list
              anyOf: [{ $ref: '#/components/schemas/SessionFilter' }, { type: 'null' }]
      responses:
        '200':
          description: The session.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Session' }
components:
  schemas:
    SessionFilter:
      type: object
      required: [workspace]
      properties:
        workspace: { type: string, description: The workspace to list. }
        limit: { type: integer, description: The most sessions to return. }
    Session:
      type: object
      required: [id]
      properties:
        id: { type: string }
`;

/** The config on v1, declaring the body's model; `enable_v2: true` is appended for v2. */
const sessionsConfig = `organization: { name: sessionco }
environments:
  production: https://api.sessions.invalid
resources:
  sessions:
    models:
      session: Session
      session_filter: SessionFilter
    methods:
      list: post /sessions/list
targets:
  go: { package_name: sessionco, options: { go_module_path_override: example.invalid/sessionco-go } }
`;

/** The config on v2. */
const sessionsV2Config = sessionsConfig.replace(
  'sessionco-go }',
  'sessionco-go, enable_v2: true }',
);

/**
 * The SDK's Go test: the spread fields are sent as the body's own keys, the unset optional one left
 * out. `PARAMS` takes the surface's params literal.
 */
const sessionsGoTest = `package sessionco_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/sessionco-go"
	"example.invalid/sessionco-go/option"
)

func TestSpreadBody(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if r.URL.Path != "/sessions/list" || string(body) != \`{"workspace":"w"}\` {
			t.Errorf("request %s %q", r.URL.Path, body)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"s"}\`))
	}))
	defer server.Close()
	client := sessionco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	session, err := client.Sessions.List(context.Background(), sessionco.SessionListParams{PARAMS})
	if err != nil || session.ID != "s" {
		t.Fatalf("session %#v %v", session, err)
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

describe('a nullable declared-model body, spread on both Go surfaces (M18 task 1324 fix round 1, UNCONFIRMED)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-nullable-body-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the model of the spec under a config.
   *
   * @param configYaml - the config.
   * @returns the model.
   */
  async function buildModel(configYaml: string): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(directory, 'openapi.yml'), sessionsSpec);
    writeFileSync(join(directory, 'stainless.yml'), configYaml);
    return buildFixtureModel(directory, ['go']);
  }

  /**
   * Writes the SDK of a config, refusing nothing.
   *
   * @param configYaml - the config.
   * @returns the written files.
   */
  async function writeSdk(configYaml: string): Promise<readonly IOutputFile[]> {
    const model = await buildModel(configYaml);
    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
    return goWriter.write(model, context);
  }

  /**
   * Writes an SDK with the Go test beside it, gofmt-checks it, vets it and runs the test offline.
   *
   * @param configYaml - the config.
   * @param name - the SDK's directory name.
   * @param paramsLiteral - the fields of the test's `SessionListParams` literal.
   */
  async function writeAndRun(
    configYaml: string,
    name: string,
    paramsLiteral: string,
  ): Promise<void> {
    const directory = join(root, name);
    writeTree(directory, await writeSdk(configYaml));
    writeFileSync(
      join(directory, 'spread_body_test.go'),
      sessionsGoTest.replace('PARAMS', paramsLiteral),
    );
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
    await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf('string');
  }

  it.each([
    ['v1', sessionsConfig, '\tWorkspace param.Field[string] `json:"workspace" api:"required"`'],
    ['v2', sessionsV2Config, '\tLimit param.Opt[int64] `json:"limit,omitzero"`'],
  ])(
    'spreads the fields on %s, optional ones optional, and writes no SessionFilter model',
    async (_surface, configYaml, fieldLine) => {
      const session = (await writeSdk(configYaml)).find(({ path }) => path === 'session.go');
      const source = session?.content ?? '';

      expect(source).toContain('type SessionListParams struct {');
      expect(source).toContain(fieldLine);
      expect(source).not.toContain('SessionFilter');
      expect(source).toMatchSnapshot();
    },
  );

  it(
    'sends the spread v1 body, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      await writeAndRun(sessionsConfig, 'v1', 'Workspace: sessionco.F("w")');
    },
  );

  it(
    'sends the spread v2 body, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      await writeAndRun(sessionsV2Config, 'v2', 'Workspace: "w"');
    },
  );
});
