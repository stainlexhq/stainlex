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
 * Honcho's v2 params shapes (test/fixtures/openapi/honcho/openapi.json): nullable maps of unknown
 * values (`metadata`), a nullable list, a nullable map of a declared model (`sessions.get_or_create`
 * `peers`), a list of a model whose own map is nullable (`MessageCreate`), and a nullable
 * `date-time` in the query (`keys.create` `expires_at`).
 */
const sessionsSpec = `openapi: 3.1.0
info: { title: Sessions, version: 1.0.0 }
paths:
  /sessions:
    post:
      operationId: createSession
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [id]
              properties:
                id: { type: string }
                metadata:
                  anyOf: [{ type: object, additionalProperties: true }, { type: 'null' }]
                tags:
                  anyOf: [{ type: array, items: { type: string } }, { type: 'null' }]
                peers:
                  anyOf:
                    - { type: object, additionalProperties: { $ref: '#/components/schemas/PeerConfig' } }
                    - { type: 'null' }
                messages:
                  type: array
                  items: { $ref: '#/components/schemas/MessageCreate' }
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Session' }
  /keys:
    post:
      operationId: createKey
      parameters:
        - name: expires_at
          in: query
          schema:
            anyOf: [{ type: string, format: date-time }, { type: 'null' }]
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Session' }
components:
  schemas:
    Session:
      type: object
      required: [id]
      properties:
        id: { type: string }
    PeerConfig:
      type: object
      properties:
        observe_me:
          anyOf: [{ type: boolean }, { type: 'null' }]
    MessageCreate:
      type: object
      required: [content]
      properties:
        content: { type: string }
        metadata:
          anyOf: [{ type: object, additionalProperties: true }, { type: 'null' }]
`;

/** The config, on v2: these shapes are v2's (task 1422; ruling R37). */
const sessionsConfig = `organization: { name: sessions }
environments:
  production: https://sessions.invalid
resources:
  sessions:
    models: { session: Session, peer_config: PeerConfig, message_create: MessageCreate }
    methods:
      create: post /sessions
  keys:
    methods:
      create: post /keys
targets:
  go:
    package_name: sessions
    options: { go_module_path_override: example.invalid/sessions-go, enable_v2: true }
`;

/**
 * The SDK's Go test: a nullable map set to null with `param.NullMap` is sent as `null`, an unset
 * one is left out, a map of params forms and a list of them are sent whole, and the nullable
 * query time is sent as RFC 3339.
 */
const sessionsGoTest = `package sessions_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"example.invalid/sessions-go"
	"example.invalid/sessions-go/option"
	"example.invalid/sessions-go/packages/param"
)

const wantBody = \`{"id":"s1","messages":[{"content":"hi","metadata":{"k":1}}],"metadata":null,"peers":{"p1":{"observe_me":true}}}\`

func TestNullableParams(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/keys" {
			if got := r.URL.Query().Get("expires_at"); got != "2026-12-24T10:00:00Z" {
				t.Errorf("expires_at %q", got)
			}
		} else if body, _ := io.ReadAll(r.Body); string(body) != wantBody {
			t.Errorf("body %s", body)
		}
		_, _ = w.Write([]byte(\`{"id":"s1"}\`))
	}))
	defer server.Close()
	client := sessions.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	_, err := client.Sessions.New(context.Background(), sessions.SessionNewParams{
		ID:       "s1",
		Metadata: param.NullMap[map[string]any](),
		Peers:    map[string]sessions.PeerConfigParam{"p1": {ObserveMe: param.NewOpt(true)}},
		Messages: []sessions.MessageCreateParam{{Content: "hi", Metadata: map[string]any{"k": 1}}},
	})
	if err != nil {
		t.Fatalf("new %v", err)
	}
	expiresAt := time.Date(2026, 12, 24, 10, 0, 0, 0, time.UTC)
	_, err = client.Keys.New(context.Background(), sessions.KeyNewParams{ExpiresAt: param.NewOpt(expiresAt)})
	if err != nil {
		t.Fatalf("keys %v", err)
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

describe('nullable maps and lists and a nullable query time in v2 params (M18 task 1422, ruling R37)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-nullable-params-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the model of a spec and the config.
   *
   * @param spec - the OpenAPI document.
   * @returns the model.
   */
  async function buildModel(spec: string = sessionsSpec): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(directory, 'openapi.yml'), spec);
    writeFileSync(join(directory, 'stainless.yml'), sessionsConfig);
    return buildFixtureModel(directory, ['go']);
  }

  it('writes the nullable maps and lists plainly, a map of params forms and an optional query time (UNCONFIRMED)', async () => {
    const model = await buildModel();

    const files = await goWriter.write(model, context);

    expect(goWriter.inspect(model).shapes).toEqual([]);
    const session = files.find((file) => file.path === 'session.go')?.content ?? '';
    const key = files.find((file) => file.path === 'key.go')?.content ?? '';
    expect(session).toMatch(/Metadata map\[string\]any +`json:"metadata,omitzero"`/);
    expect(session).toMatch(/Tags +\[\]string +`json:"tags,omitzero"`/);
    expect(session).toMatch(/Peers +map\[string\]PeerConfigParam +`json:"peers,omitzero"`/);
    expect(key).toMatch(
      /ExpiresAt param\.Opt\[time\.Time\] `query:"expires_at,omitzero" format:"date-time" json:"-"`/,
    );
    expect(session).toMatchSnapshot();
    expect(key).toMatchSnapshot();
  });

  it('refuses a nullable list in the query, where URLQuery sends no null (ruling R49)', async () => {
    const queryList = sessionsSpec.replace(
      '- name: expires_at',
      `- name: labels
          in: query
          schema:
            anyOf: [{ type: array, items: { type: string } }, { type: 'null' }]
        - name: expires_at`,
    );

    const model = await buildModel(queryList);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method keys.create: query parameter labels',
    ]);
  });

  it(
    'sends null maps, maps of params forms and the query time against a mock server, gofmt- and vet-clean',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel();
      expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
      const directory = join(root, 'v2');
      writeTree(directory, await goWriter.write(model, context));
      writeFileSync(join(directory, 'sessions_test.go'), sessionsGoTest);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
    },
  );
});
