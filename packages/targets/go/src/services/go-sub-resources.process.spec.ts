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
 * A spec with H's sub-resource shapes (task 636 B2): `instances` with a sub-resource `volumes`
 * whose methods take two path parameters (H's `Attach` and `Detach`), and a second level, `tags`,
 * whose method takes three and declares its own model.
 */
const instancesSpec = `openapi: 3.0.3
info: { title: Instances API, version: 1.0.0 }
paths:
  /instances/{id}:
    get:
      operationId: getInstance
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The instance.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Instance' }
  /instances/{id}/volumes/{volume_id}:
    post:
      operationId: attachVolume
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
        - { name: volume_id, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [mount_path]
              properties:
                mount_path: { type: string, description: Path where volume should be mounted }
                readonly: { type: boolean }
      responses:
        '200':
          description: The instance.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Instance' }
    delete:
      operationId: detachVolume
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
        - { name: volume_id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The instance.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Instance' }
  /instances/{id}/volumes/{volume_id}/tags/{tag}:
    delete:
      operationId: deleteVolumeTag
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
        - { name: volume_id, in: path, required: true, schema: { type: string } }
        - { name: tag, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The removed tag.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/VolumeTag' }
components:
  schemas:
    Instance:
      type: object
      required: [id]
      properties:
        id: { type: string }
    VolumeTag:
      type: object
      required: [tag]
      properties:
        tag: { type: string }
`;

/** The instances config on v2: a top-level resource, a sub-resource and a sub-sub-resource. */
const instancesConfig = `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  instances:
    models: { instance: Instance }
    methods:
      retrieve: get /instances/{id}
    subresources:
      volumes:
        methods:
          attach: post /instances/{id}/volumes/{volume_id}
          detach: delete /instances/{id}/volumes/{volume_id}
        subresources:
          tags:
            models: { volume_tag: VolumeTag }
            methods:
              delete: delete /instances/{id}/volumes/{volume_id}/tags/{tag}
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go, enable_v2: true } }
`;

/**
 * The SDK's Go test: each nested service sends its request to a local server, the path fields
 * filling the path before the positional argument, and an empty path field is refused.
 */
const instancesGoTest = `package hostco_test

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/hostco-go"
	"example.invalid/hostco-go/option"
)

func TestSubResources(t *testing.T) {
	var requests []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		requests = append(requests, r.Method+" "+r.URL.Path+" "+string(body))
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Path == "/instances/i1/volumes/v1/tags/t1" {
			_, _ = w.Write([]byte(\`{"tag":"t1"}\`))
			return
		}
		_, _ = w.Write([]byte(\`{"id":"i1"}\`))
	}))
	defer server.Close()
	client := hostco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	ctx := context.Background()
	if _, err := client.Instances.Volumes.Attach(ctx, "v1", hostco.InstanceVolumeAttachParams{ID: "i1", MountPath: "/data"}); err != nil {
		t.Fatal(err)
	}
	if _, err := client.Instances.Volumes.Detach(ctx, "v1", hostco.InstanceVolumeDetachParams{ID: "i1"}); err != nil {
		t.Fatal(err)
	}
	tag, err := client.Instances.Volumes.Tags.Delete(ctx, "t1", hostco.InstanceVolumeTagDeleteParams{ID: "i1", VolumeID: "v1"})
	if err != nil || tag.Tag != "t1" {
		t.Fatalf("tag %#v %v", tag, err)
	}
	if _, err := client.Instances.Volumes.Attach(ctx, "v1", hostco.InstanceVolumeAttachParams{MountPath: "/data"}); err == nil || err.Error() != "missing required id parameter" {
		t.Fatalf("missing id: %v", err)
	}
	want := []string{
		\`POST /instances/i1/volumes/v1 {"mount_path":"/data"}\`,
		"DELETE /instances/i1/volumes/v1 ",
		"DELETE /instances/i1/volumes/v1/tags/t1 ",
	}
	if len(requests) != len(want) {
		t.Fatalf("requests %q", requests)
	}
	for index, request := range want {
		if requests[index] != request {
			t.Fatalf("request %d: %q, want %q", index, requests[index], request)
		}
	}
}
`;

/** The v1 config: one sub-resource whose method keeps its one path parameter positional. */
const v1Config = `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  instances:
    models: { instance: Instance }
    methods:
      retrieve: get /instances/{id}
    subresources:
      volume_tags:
        models: { volume_tag: VolumeTag }
        methods:
          retrieve: get /tags/{tag}
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go } }
`;

/** The v1 spec: an instance and a tag, each read by one path parameter. */
const v1Spec = `openapi: 3.0.3
info: { title: Instances API, version: 1.0.0 }
paths:
  /instances/{id}:
    get:
      operationId: getInstance
      parameters:
        - { name: id, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The instance.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Instance' }
  /tags/{tag}:
    get:
      operationId: getTag
      parameters:
        - { name: tag, in: path, required: true, schema: { type: string } }
      responses:
        '200':
          description: The tag.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/VolumeTag' }
components:
  schemas:
    Instance:
      type: object
      required: [id]
      properties:
        id: { type: string }
    VolumeTag:
      type: object
      required: [tag]
      properties:
        tag: { type: string }
`;

/** The v1 SDK's Go test: the nested service, held by pointer, sends its request. */
const v1GoTest = `package hostco_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/hostco-go"
	"example.invalid/hostco-go/option"
)

func TestSubResources(t *testing.T) {
	var path string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		path = r.URL.Path
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"tag":"t1"}\`))
	}))
	defer server.Close()
	client := hostco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	var service *hostco.InstanceVolumeTagService = client.Instances.VolumeTags
	tag, err := service.Get(context.Background(), "t1")
	if err != nil || tag.Tag != "t1" || path != "/tags/t1" {
		t.Fatalf("tag %#v %v %s", tag, err, path)
	}
}
`;

/**
 * H's shape (task 639 Go 4d): a model declared on `instances` and named like its sub-resource's
 * class, as `instances.snapshot_schedule` beside the sub-resource `snapshot_schedule`
 * (H:instance.go:1184, instancesnapshotschedule.go:24@8dd4897), on v2.
 */
const parentClassNamedConfig = `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  instances:
    models: { instance: Instance, volume_tag: VolumeTag }
    methods:
      retrieve: get /instances/{id}
    subresources:
      volume_tag:
        methods:
          retrieve: get /tags/{tag}
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go, enable_v2: true } }
`;

/**
 * K's shape (task 639 Go 4d): a sub-resource declaring a model named like its own class, as
 * `recipients.channel_data.channel_data` (K:recipientchanneldata.go:20, 34@4b86a0d), on v1.
 */
const ownClassNamedConfig = `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  instances:
    models: { instance: Instance }
    methods:
      retrieve: get /instances/{id}
    subresources:
      volume_tag:
        models: { volume_tag: VolumeTag }
        methods:
          retrieve: get /tags/{tag}
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go } }
`;

/** The Go test of both shapes: the sub-resource's method returns the model under its own name. */
const classNamedGoTest = `package hostco_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/hostco-go"
	"example.invalid/hostco-go/option"
)

func TestClassNamedModel(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"tag":"t1"}\`))
	}))
	defer server.Close()
	client := hostco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	var tag *hostco.VolumeTag
	tag, err := client.Instances.VolumeTag.Get(context.Background(), "t1")
	if err != nil || tag.Tag != "t1" {
		t.Fatalf("tag %#v %v", tag, err)
	}
}
`;

/**
 * H's shape (D113): `instances` declares `port_mapping`, whose schema no method reaches
 * (H stainless.yml:90@ebac695, openapi.yml@ebac695), on v2.
 */
const unreachedSpec = v1Spec.replace(
  '    VolumeTag:\n',
  '    PortMapping:\n      type: object\n      required: [port]\n      properties:\n        port: { type: integer }\n    VolumeTag:\n',
);

/** The unreached model's config, on v2; `{forced}` is replaced by its `force_generation` entry. */
const unreachedConfig = `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  instances:
    models: { instance: Instance, volume_tag: VolumeTag, port_mapping: {forced} }
    methods:
      retrieve: get /instances/{id}
      tag: get /tags/{tag}
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go, enable_v2: true } }
`;

/** The unreached model's Go test: the instance is still read. */
const unreachedGoTest = `package hostco_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/hostco-go"
	"example.invalid/hostco-go/option"
)

func TestUnreachedModel(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"id":"i1"}\`))
	}))
	defer server.Close()
	client := hostco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	instance, err := client.Instances.Get(context.Background(), "i1")
	if err != nil || instance.ID != "i1" {
		t.Fatalf("instance %#v %v", instance, err)
	}
}
`;

/**
 * A spec with A's skill-version shape (task 636 B2): a sub-resource method with a path field and a
 * header field and nothing else (A:betaskillversion.go:62-78, 334-341@80df704).
 */
const skillsSpec = `openapi: 3.0.3
info: { title: Skills API, version: 1.0.0 }
paths:
  /skills/{skill_id}/versions/{version}:
    get:
      operationId: getSkillVersion
      parameters:
        - { name: skill_id, in: path, required: true, description: Unique identifier for the skill., schema: { type: string } }
        - { name: version, in: path, required: true, schema: { type: string } }
        - { name: x-feature, in: header, schema: { type: array, items: { $ref: '#/components/schemas/Feature' } } }
      responses:
        '200':
          description: The version.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/SkillVersion' }
components:
  schemas:
    Feature:
      anyOf:
        - { type: string }
        - { type: string, enum: [alpha, beta], x-stainless-nominal: false }
    SkillVersion:
      type: object
      required: [version]
      properties:
        version: { type: string }
`;

/** The skills config on v2, the version read through a sub-resource. */
const skillsConfig = `organization: { name: skillco }
environments:
  production: https://api.skills.invalid
resources:
  skills:
    models: { feature: Feature }
    subresources:
      versions:
        models: { skill_version: SkillVersion }
        methods:
          retrieve: get /skills/{skill_id}/versions/{version}
targets:
  go: { package_name: skillco, options: { go_module_path_override: example.invalid/skillco-go, enable_v2: true } }
`;

/** The skills SDK's Go test: the path field fills the path, the header is sent, no body. */
const skillsGoTest = `package skillco_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"example.invalid/skillco-go"
	"example.invalid/skillco-go/option"
)

func TestPathAndHeader(t *testing.T) {
	var request string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		request = r.Method + " " + r.URL.Path + " " + r.Header.Get("x-feature")
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(\`{"version":"v2"}\`))
	}))
	defer server.Close()
	client := skillco.NewClient(option.WithBaseURL(server.URL+"/"), option.WithMaxRetries(0))
	params := skillco.SkillVersionGetParams{SkillID: "s1", XFeature: []skillco.Feature{skillco.FeatureAlpha}}
	version, err := client.Skills.Versions.Get(context.Background(), "v2", params)
	if err != nil || version.Version != "v2" || request != "GET /skills/s1/versions/v2 alpha" {
		t.Fatalf("version %#v %v %q", version, err, request)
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

describe('sub-resources on the Go surfaces (M7 task 636 B2, GH1, GA1)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-sub-resources-'));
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
    expect(goWriter.inspect(model).shapes).toEqual([]);
    const files = await goWriter.write(model, context);
    const directory = join(root, name);
    writeTree(directory, files);
    writeFileSync(join(directory, 'subresource_test.go'), goTest);
    expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
    await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf('string');
    return files;
  }

  it(
    'GH1: writes a sub-resource as a nested service in its own file, and a path parameter before the last as a params field (v2)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(instancesSpec, instancesConfig);

      const files = await writeAndRun(model, 'v2', instancesGoTest);

      const source = (path: string): string =>
        files.find((file) => file.path === path)?.content ?? '';
      expect(source('instance.go')).toMatch(
        /Options +\[\]option\.RequestOption\n\tVolumes +InstanceVolumeService\n}/,
      );
      expect(source('instance.go')).toContain('\tr.Volumes = NewInstanceVolumeService(opts...)\n');
      expect(source('instancevolume.go')).toContain(
        'func (r *InstanceVolumeService) Attach(ctx context.Context, volumeID string, params InstanceVolumeAttachParams, opts ...option.RequestOption) (res *Instance, err error) {',
      );
      expect(source('instancevolume.go')).toContain(
        'func (r *InstanceVolumeService) Detach(ctx context.Context, volumeID string, body InstanceVolumeDetachParams, opts ...option.RequestOption) (res *Instance, err error) {',
      );
      expect(source('instancevolume.go')).toContain(
        '\tpath := fmt.Sprintf("instances/%s/volumes/%s", body.ID, volumeID)\n\terr = requestconfig.ExecuteNewRequest(ctx, http.MethodDelete, path, nil, &res, opts...)\n',
      );
      expect(source('instancevolume.go')).toContain(
        'type InstanceVolumeDetachParams struct {\n\tID string `path:"id" api:"required" json:"-"`\n\tparamObj\n}',
      );
      expect(source('instancevolume.go')).toMatch(
        /type InstanceVolumeAttachParams struct \{\n\tID string `path:"id" api:"required" json:"-"`\n\t\/\/ Path where volume should be mounted\n\tMountPath string/,
      );
      expect(source('instancevolumetag.go')).toContain('type VolumeTag struct {');
      expect(source('instance.go')).not.toContain('type VolumeTag struct');
    },
  );

  it(
    'GH1: writes a sub-resource as a nested service held by pointer (v1)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(v1Spec, v1Config);

      const files = await writeAndRun(model, 'v1', v1GoTest);

      const instance = files.find(({ path }) => path === 'instance.go')?.content ?? '';
      expect(instance).toContain('\tr.VolumeTags = NewInstanceVolumeTagService(opts...)\n');
      expect(files.map(({ path }) => path)).toContain('instancevolumetag.go');
    },
  );

  it.each([
    // The SDK model keeps the first name itself (H-M7 7) and renames the second, which Go gives back.
    [
      'declared on the parent, as H writes it (v2)',
      'parent-class-named',
      parentClassNamedConfig,
      'VolumeTag',
    ],
    [
      'declared on the sub-resource, as K writes it (v1)',
      'own-class-named',
      ownClassNamedConfig,
      'VolumeTag2',
    ],
  ])(
    'keeps the name of a model named like a sub-resource class, %s (task 639 Go 4d)',
    { timeout: goColdBuildTimeoutMs },
    async (_shape, name, configYaml, modelName) => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(v1Spec, configYaml);

      const files = await writeAndRun(model, name, classNamedGoTest);

      expect(model.models.map((definition) => definition.name)).toContain(modelName);
      const sources = files.map(({ content }) => content).join('\n');
      expect(sources).toContain('type VolumeTag struct {');
      expect(sources).toMatch(
        /\) Get\(ctx context\.Context, tag string, opts \.\.\.option\.RequestOption\) \(res \*VolumeTag, err error\) \{/,
      );
      expect(sources).not.toContain('VolumeTag2');
    },
  );

  it.each([
    ['leaves out a declared model no method reaches, as H does', 'unreached', 'PortMapping', false],
    [
      'writes it when force_generation keeps it',
      'forced',
      '{ openapi_uri: PortMapping, force_generation: true }',
      true,
    ],
  ])(
    'D113: %s (v2)',
    { timeout: goColdBuildTimeoutMs },
    async (_rule, name, portMappingEntry, isWritten) => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(
        unreachedSpec,
        unreachedConfig.replace('{forced}', portMappingEntry),
      );

      const files = await writeAndRun(model, name, unreachedGoTest);

      expect(model.models.find(({ name: modelName }) => modelName === 'PortMapping')).toMatchObject(
        {
          isReachedByMethod: false,
          isReachedByForcedModel: isWritten,
          isForced: isWritten,
        },
      );
      const sources = files.map(({ content }) => content).join('\n');
      expect(sources.includes('type PortMapping struct {')).toBe(isWritten);
      expect(sources).toContain('type VolumeTag struct {');
      expect(
        goWriter.languageProfile
          .listWrittenModels(['instances'], model)
          .map(({ name: modelName }) => modelName),
      ).toEqual(isWritten ? ['Instance', 'VolumeTag', 'PortMapping'] : ['Instance', 'VolumeTag']);
    },
  );

  it(
    'D113: writes what a forced model names, though no method reaches it (v2, fix round 2)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(
        unreachedSpec.replace(
          '        port: { type: integer }\n',
          "        port: { type: integer }\n        protocol: { $ref: '#/components/schemas/Protocol' }\n    Protocol: { type: string, enum: [tcp, udp] }\n",
        ),
        unreachedConfig.replace(
          'port_mapping: {forced} }',
          'port_mapping: { openapi_uri: PortMapping, force_generation: true }, protocol: Protocol }',
        ),
      );

      const files = await writeAndRun(model, 'forced-closure', unreachedGoTest);

      expect(model.models.find(({ name }) => name === 'Protocol')).toMatchObject({
        isReachedByMethod: false,
        isReachedByForcedModel: true,
        isForced: false,
      });
      const sources = files.map(({ content }) => content).join('\n');
      expect(sources).toContain('type PortMapping struct {');
      expect(sources).toContain('type Protocol string');
    },
  );

  it(
    'GA1: writes a path field beside a header field as params, sent as nil (v2)',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(skillsSpec, skillsConfig);

      const files = await writeAndRun(model, 'skills', skillsGoTest);

      const source = files.find(({ path }) => path === 'skillversion.go')?.content ?? '';
      expect(source).toContain(
        'func (r *SkillVersionService) Get(ctx context.Context, version string, params SkillVersionGetParams, opts ...option.RequestOption) (res *SkillVersion, err error) {',
      );
      expect(source).toContain(
        '\tpath := fmt.Sprintf("skills/%s/versions/%s", params.SkillID, version)\n\terr = requestconfig.ExecuteNewRequest(ctx, http.MethodGet, path, nil, &res, opts...)\n',
      );
      expect(source).toMatch(
        /type SkillVersionGetParams struct \{\n\t\/\/ Unique identifier for the skill\.\n\tSkillID +string +`path:"skill_id" api:"required" json:"-"`\n\tXFeature/,
      );
    },
  );

  it('GH1: refuses the sub-resource shape no pin shows, and writes a path field alone on a GET (v2, M18 task 1424)', async () => {
    const refusedConfig = instancesConfig
      .replace(
        '          detach: delete /instances/{id}/volumes/{volume_id}\n',
        '          detach: delete /instances/{id}/volumes/{volume_id}\n          retrieve: get /instances/{id}/volumes/{volume_id}\n',
      )
      .replace('          tags:\n', '          tags:\n            standalone_api: true\n');
    const refusedSpec = instancesSpec.replace(
      '    delete:\n      operationId: detachVolume\n',
      "    get:\n      operationId: getVolume\n      parameters:\n        - { name: id, in: path, required: true, schema: { type: string } }\n        - { name: volume_id, in: path, required: true, schema: { type: string } }\n      responses:\n        '200':\n          description: The instance.\n          content:\n            application/json:\n              schema: { $ref: '#/components/schemas/Instance' }\n    delete:\n      operationId: detachVolume\n",
    );
    const v2Model = await buildModel(refusedSpec, refusedConfig);
    const v1Model = await buildModel(
      instancesSpec,
      instancesConfig.replace(', enable_v2: true', ''),
    );

    expect(goWriter.inspect(v2Model).shapes.map(({ description }) => description)).toEqual([
      'resource instances.volumes.tags: a standalone API sub-resource',
    ]);
    expect(goWriter.inspect(v1Model).shapes.map(({ description }) => description)).toEqual([
      'method instances.volumes.attach: path parameter id',
      'method instances.volumes.detach: path parameter id',
      'method instances.volumes.tags.delete: path parameter id',
      'method instances.volumes.tags.delete: path parameter volume_id',
    ]);
  });

  it('GH1: refuses a path field alone on PUT and PATCH, and writes one beside query fields or a multipart body (v2, M18 task 1424)', async () => {
    const pathPair = (wireName: string): string =>
      `        - { name: id, in: path, required: true, schema: { type: string } }\n        - { name: ${wireName}, in: path, required: true, schema: { type: string } }\n`;
    const instanceResponse =
      "      responses:\n        '200':\n          description: The instance.\n          content:\n            application/json:\n              schema: { $ref: '#/components/schemas/Instance' }\n";
    const refusedSpec = `openapi: 3.0.3
info: { title: Instances API, version: 1.0.0 }
paths:
  /instances/{id}/volumes/{volume_id}:
    get:
      operationId: getVolume
      parameters:
${pathPair('volume_id')}        - { name: limit, in: query, schema: { type: integer } }
${instanceResponse}    put:
      operationId: putVolume
      parameters:
${pathPair('volume_id')}${instanceResponse}    patch:
      operationId: patchVolume
      parameters:
${pathPair('volume_id')}${instanceResponse}  /instances/{id}/files/{file_id}:
    post:
      operationId: uploadFile
      parameters:
${pathPair('file_id')}      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [file]
              properties:
                file: { type: string, format: binary }
${instanceResponse}components:
  schemas:
    Instance:
      type: object
      required: [id]
      properties:
        id: { type: string }
`;
    const refusedConfig = `organization: { name: hostco }
environments:
  production: https://api.hosts.invalid
resources:
  instances:
    models: { instance: Instance }
    methods:
      retrieve_volume: get /instances/{id}/volumes/{volume_id}
      put_volume: put /instances/{id}/volumes/{volume_id}
      patch_volume: patch /instances/{id}/volumes/{volume_id}
      upload_file: post /instances/{id}/files/{file_id}
targets:
  go: { package_name: hostco, options: { go_module_path_override: example.invalid/hostco-go, enable_v2: true } }
`;
    const model = await buildModel(refusedSpec, refusedConfig);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method instances.patch_volume: path parameter id, not positional, alone on the patch verb (no pin shows one)',
      'method instances.put_volume: path parameter id, not positional, alone on the put verb (no pin shows one)',
    ]);
  });
});
