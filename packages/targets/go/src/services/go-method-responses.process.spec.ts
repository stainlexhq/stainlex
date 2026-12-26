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
 * A spec with H's and A's per-method response shapes (task 636 B3): `GET /health` answers with a
 * schema no config model declares, holding an inline enum (H:health.go:36-64@8dd4897), and
 * `POST /skills` answers with another (A:betaskill.go:117-157@80df704), beside a declared model.
 */
const healthSpec = `openapi: 3.0.3
info: { title: Health API, version: 1.0.0 }
paths:
  /health:
    get:
      operationId: getHealth
      responses:
        '200':
          description: Service is healthy
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Health' }
  /skills:
    post:
      operationId: createSkill
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [display_title]
              properties:
                display_title: { type: string }
      responses:
        '200':
          description: The skill.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/CreateSkillResponse' }
    get:
      operationId: getSkill
      responses:
        '200':
          description: The skill.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Skill' }
components:
  schemas:
    Health:
      type: object
      required: [status]
      properties:
        status: { type: string, enum: [ok] }
    CreateSkillResponse:
      type: object
      required: [id, created_at]
      properties:
        id: { type: string, description: Unique identifier for the skill. }
        created_at: { type: string, format: date-time }
        type: { type: string, const: skill_created, default: skill_created }
    Skill:
      type: object
      required: [id]
      properties:
        id: { type: string }
`;

/** The config on v2: `Health` and `CreateSkillResponse` are no model; `Skill` is one. */
const healthConfig = `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  health:
    methods:
      check: get /health
  skills:
    models: { skill: Skill }
    methods:
      create: post /skills
      retrieve: get /skills
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go, enable_v2: true } }
`;

/** The SDK's Go test: each method decodes its own response struct. */
const healthGoTest = `package hostco_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/hostco-go"
	"example.invalid/hostco-go/option"
)

func TestMethodResponses(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/health" {
			_, _ = w.Write([]byte(\`{"status":"ok"}\`))
			return
		}
		_, _ = w.Write([]byte(\`{"id":"s1","created_at":"2026-01-02T00:00:00Z"}\`))
	}))
	defer server.Close()
	client := hostco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	health, err := client.Health.Check(ctx)
	if err != nil || health.Status != hostco.HealthCheckResponseStatusOk || health.RawJSON() != \`{"status":"ok"}\` {
		t.Fatalf("health %#v %v", health, err)
	}
	skill, err := client.Skills.New(ctx, hostco.SkillNewParams{DisplayTitle: "a"})
	if err != nil || skill.ID != "s1" || skill.CreatedAt.Year() != 2026 {
		t.Fatalf("skill %#v %v", skill, err)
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

describe('per-method response structs on the Go surfaces (M7 task 636 B3, GH1, GA1, GO2)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-method-responses-'));
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the model of a spec and config.
   *
   * @param specYaml - the spec.
   * @param configYaml - the config.
   * @returns the model.
   */
  async function buildModel(specYaml: string, configYaml: string): Promise<ISdkModel> {
    const directory = mkdtempSync(join(root, 'fixture-'));
    writeFileSync(join(directory, 'openapi.yml'), specYaml);
    writeFileSync(join(directory, 'stainless.yml'), configYaml);
    return buildFixtureModel(directory, ['go']);
  }

  /**
   * Writes an SDK with a Go test beside it, gofmt-checks it, vets it and runs the test offline.
   *
   * @param model - the SDK model.
   * @param name - the SDK's directory name.
   * @param goTest - the Go test.
   * @returns the written files.
   */
  async function writeAndRun(
    model: ISdkModel,
    name: string,
    goTest: string,
  ): Promise<readonly IOutputFile[]> {
    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
    const files = await goWriter.write(model, context);
    const directory = join(root, name);
    writeTree(directory, files);
    writeFileSync(join(directory, 'response_test.go'), goTest);
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
    await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf('string');
    return files;
  }

  it(
    'GH1: writes a response no model declares as the method struct <Service><Method>Response (v2)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(healthSpec, healthConfig);

      const files = await writeAndRun(model, 'v2', healthGoTest);

      const source = (path: string): string =>
        files.find((file) => file.path === path)?.content ?? '';
      expect(source('health.go')).toContain(
        'func (r *HealthService) Check(ctx context.Context, opts ...option.RequestOption) (res *HealthCheckResponse, err error) {',
      );
      expect(source('health.go')).toContain(
        'type HealthCheckResponse struct {\n\t// Any of "ok".\n\tStatus HealthCheckResponseStatus `json:"status" api:"required"`\n',
      );
      expect(source('health.go')).toContain(
        'type HealthCheckResponseStatus string\n\nconst (\n\tHealthCheckResponseStatusOk HealthCheckResponseStatus = "ok"\n)',
      );
      const skills = source('skill.go');
      expect(skills).toContain('(res *SkillNewResponse, err error) {');
      expect(skills).toMatch(
        /\tType +constant\.SkillCreated +`json:"type" default:"skill_created"`\n/,
      );
      expect(skills.indexOf('type Skill struct')).toBeLessThan(
        skills.indexOf('type SkillNewResponse struct'),
      );
      expect(skills.indexOf('type SkillNewResponse struct')).toBeLessThan(
        skills.indexOf('type SkillNewParams struct'),
      );
    },
  );

  it('GH1: writes an inline object response as the method struct too (v2, UNCONFIRMED composition)', async () => {
    const model = await buildModel(
      healthSpec.replace(
        "              schema: { $ref: '#/components/schemas/Health' }\n",
        '              schema: { type: object, required: [uptime], properties: { uptime: { type: integer } } }\n',
      ),
      healthConfig,
    );

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([]);
    const files = await goWriter.write(model, context);
    const health = files.find((file) => file.path === 'health.go')?.content ?? '';
    expect(health).toContain('(res *HealthCheckResponse, err error) {');
    expect(health).toContain(
      'type HealthCheckResponse struct {\n\tUptime int64 `json:"uptime" api:"required"`\n',
    );
  });

  it('GH1/GO2: refuses a method response v2 cannot write, and on v1 one with a field v1 does not write', async () => {
    const v2Model = await buildModel(
      healthSpec.replace(
        '        status: { type: string, enum: [ok] }\n',
        '        status: { type: string, enum: [ok] }\n        detail: { type: object, nullable: true, properties: { a: { type: string } } }\n',
      ),
      healthConfig,
    );
    const v1Model = await buildModel(healthSpec, healthConfig.replace(', enable_v2: true', ''));

    // Since M18 task 1423 a nullable inline object in a response is written, not refused.
    expect(goWriter.inspect(v2Model).shapes.map(({ description }) => description)).toEqual([]);
    // Since task 636 B3-v1, v1 writes a method's own response struct; `type`, a constant, is a
    // field v1 does not write.
    expect(goWriter.inspect(v1Model).shapes.map(({ description }) => description)).toEqual([
      'method skills.create: its response',
    ]);
  });

  it('refuses a whole nullable response object on v2: no pin and no Honcho method answers with one (ruling R49)', async () => {
    const v2Model = await buildModel(
      healthSpec.replace(
        '    Health:\n      type: object\n',
        '    Health:\n      type: object\n      nullable: true\n',
      ),
      healthConfig,
    );

    expect(goWriter.inspect(v2Model).shapes.map(({ description }) => description)).toEqual([
      'method health.check: its response',
    ]);
  });
});
