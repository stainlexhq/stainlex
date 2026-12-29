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
 * A spec with H's inline object shapes (task 636 part B): a response model holding an inline object
 * through a `$ref` to an unconfigured schema (`gpu`, H's `InstanceGPU`) and a direct one with its
 * own inline enum and a nested object (`network`), and a method body holding an inline object
 * (`gpu`, H's `InstanceNewParamsGPU`) with a nested one.
 */
const machinesSpec = `openapi: 3.0.3
info: { title: Machines API, version: 1.0.0 }
paths:
  /machines:
    post:
      operationId: createMachine
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [name]
              properties:
                name: { type: string }
                gpu:
                  type: object
                  description: GPU configuration for the machine
                  properties:
                    profile: { type: string, description: vGPU profile name }
                    limits:
                      type: object
                      required: [count]
                      properties:
                        count: { type: integer }
      responses:
        '200':
          description: The machine.
          content:
            application/json:
              schema: { $ref: '#/components/schemas/Machine' }
components:
  schemas:
    GPUInfo:
      type: object
      description: GPU information attached to the machine
      required: [profile]
      properties:
        profile: { type: string }
    Machine:
      type: object
      required: [id]
      properties:
        id: { type: string }
        gpu: { $ref: '#/components/schemas/GPUInfo' }
        network:
          type: object
          description: Network configuration of the machine
          properties:
            enabled: { type: boolean }
            mode: { type: string, enum: [nat, bridge], description: The network mode. }
            egress:
              type: object
              properties:
                allowed: { type: boolean }
`;

/** The machines config on v2. */
const machinesConfig = `organization: { name: machineco }
environments:
  production: https://api.machines.invalid
resources:
  machines:
    models: { machine: Machine }
    methods:
      create: post /machines
targets:
  go: { package_name: machineco, options: { go_module_path_override: example.invalid/machineco-go, enable_v2: true } }
`;

/** The SDK's Go test: nested response objects decode; a nested body object encodes. */
const machinesGoTest = `package machineco_test

import (
	"encoding/json"
	"testing"

	"example.invalid/machineco-go"
)

func TestInlineObjects(t *testing.T) {
	var machine machineco.Machine
	data := \`{"id":"m","gpu":{"profile":"L40S"},"network":{"enabled":true,"mode":"nat","egress":{"allowed":false}}}\`
	if err := json.Unmarshal([]byte(data), &machine); err != nil {
		t.Fatal(err)
	}
	if machine.GPU.Profile != "L40S" || !machine.Network.Enabled || machine.Network.Mode != machineco.MachineNetworkModeNat || !machine.Network.Egress.JSON.Allowed.Valid() {
		t.Fatalf("machine %#v", machine)
	}
	params := machineco.MachineNewParams{Name: "m", GPU: machineco.MachineNewParamsGPU{Profile: machineco.String("p"), Limits: machineco.MachineNewParamsGPULimits{Count: 2}}}
	encoded, err := json.Marshal(params)
	if err != nil || string(encoded) != \`{"name":"m","gpu":{"profile":"p","limits":{"count":2}}}\` {
		t.Fatalf("params %s %v", encoded, err)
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

describe('inline objects on the v2 Go surface (M7 task 636 part B, GH1, GA1)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter } = createGoModule(modelNamingService);
  let root: string;

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-inline-objects-'));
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

  it(
    'GH1: writes an inline object as <Owner><Field>, declared after its owner in field order, in a response and a JSON body',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const model = await buildModel(machinesSpec, machinesConfig);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      const files = await goWriter.write(model, context);
      const directory = join(root, 'machines');
      writeTree(directory, files);
      writeFileSync(join(directory, 'inline_test.go'), machinesGoTest);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
      await expect(runGoOffline(directory, ['test', '-count=1', '.'])).resolves.toBeTypeOf(
        'string',
      );
      const source = files.find(({ path }) => path === 'machine.go')?.content ?? '';
      for (const field of [
        /GPU +MachineGPU +`json:"gpu"`/,
        /Network +MachineNetwork +`json:"network"`/,
        /Egress +MachineNetworkEgress +`json:"egress"`/,
        /GPU +MachineNewParamsGPU +`json:"gpu,omitzero"`/,
        /Limits +MachineNewParamsGPULimits +`json:"limits,omitzero"`/,
      ]) {
        expect(source).toMatch(field);
      }
      const order = [
        'type Machine struct',
        '// GPU information attached to the machine\ntype MachineGPU struct',
        '// Network configuration of the machine\ntype MachineNetwork struct',
        'type MachineNetworkEgress struct',
        '// The network mode.\ntype MachineNetworkMode string',
        'type MachineNewParams struct',
        '// GPU configuration for the machine\ntype MachineNewParamsGPU struct',
        '// The property Count is required.\ntype MachineNewParamsGPULimits struct',
      ].map((declaration) => source.indexOf(declaration));
      expect(order.every((index) => index >= 0)).toBe(true);
      expect([...order].sort((first, second) => first - second)).toEqual(order);
    },
  );

  it('GH1: refuses a response inline object whose members clash, as a model whose members clash is', async () => {
    const clashingSpec = machinesSpec.replace(
      '            enabled: { type: boolean }\n',
      '            enabled: { type: boolean }\n            json: { type: string }\n            extra_fields: { type: string }\n',
    );
    const model = await buildModel(clashingSpec, machinesConfig);

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'the name JSON in type MachineNetwork, declared by model Machine property network and model Machine property network',
      'the name ExtraFields in type MachineNetwork.JSON, declared by model Machine property network and model Machine property network',
    ]);
  });

  it('GH1: refuses the inline objects no pin shows: nullable, a map of nullable objects, a required enum in a body object, in the query string, a multipart body, a params form, and on v1', async () => {
    const otherPaths = [
      '  /machines/search:',
      '    get:',
      '      operationId: searchMachines',
      '      parameters:',
      '        - { name: filter, in: query, schema: { type: object, properties: { zone: { type: string } } } }',
      "      responses: { '200': { description: The machine., content: { application/json: { schema: { $ref: '#/components/schemas/Machine' } } } } }",
      '  /machines/files:',
      '    post:',
      '      operationId: uploadFile',
      '      requestBody:',
      '        required: true',
      '        content:',
      '          multipart/form-data:',
      '            schema:',
      '              type: object',
      '              required: [file]',
      '              properties:',
      '                file: { type: string, format: binary }',
      '                meta: { type: object, properties: { label: { type: string } } }',
      "      responses: { '200': { description: The machine., content: { application/json: { schema: { $ref: '#/components/schemas/Machine' } } } } }",
      '  /machines/templates:',
      '    post:',
      '      operationId: createTemplate',
      '      requestBody:',
      '        required: true',
      "        content: { application/json: { schema: { type: object, properties: { template: { $ref: '#/components/schemas/Template' } } } } }",
      "      responses: { '200': { description: The machine., content: { application/json: { schema: { $ref: '#/components/schemas/Machine' } } } } }",
      '',
    ].join('\n');
    const template =
      '    Template:\n      type: object\n      properties:\n        limits: { type: object, properties: { count: { type: integer } } }\n';
    const refusedSpec = machinesSpec
      .replace(
        "        gpu: { $ref: '#/components/schemas/GPUInfo' }\n",
        "        gpu: { $ref: '#/components/schemas/GPUInfo' }\n        spare: { type: object, nullable: true, properties: { size: { type: integer } } }\n",
      )
      .replace(
        '                    profile: { type: string, description: vGPU profile name }\n',
        '                    profile: { type: string, description: vGPU profile name }\n                    mode: { type: string, enum: [shared, exclusive] }\n',
      )
      // Since task 639 an optional enum in a body object is written; a required one stays refused.
      .replace(
        '                  description: GPU configuration for the machine\n',
        '                  description: GPU configuration for the machine\n                  required: [mode]\n',
      )
      .replace(
        '                name: { type: string }\n',
        '                name: { type: string }\n                credentials: { type: object, additionalProperties: { type: object, nullable: true, properties: { source: { type: string } } } }\n                spare_gpu: { type: object, nullable: true, properties: { size: { type: integer } } }\n',
      )
      .replace('components:\n', `${otherPaths}components:\n`)
      .replace('  schemas:\n', `  schemas:\n${template}`);
    const refusedConfig = machinesConfig
      .replace('models: { machine: Machine }', 'models: { machine: Machine, template: Template }')
      .replace(
        '      create: post /machines\n',
        '      create: post /machines\n      search: get /machines/search\n      upload: post /machines/files\n      create_template: post /machines/templates\n',
      );
    const model = await buildModel(refusedSpec, refusedConfig);
    const v1Model = await buildModel(machinesSpec, machinesConfig.replace(', enable_v2: true', ''));

    // Since M18 task 1423 a nullable response object (`Machine.spare`) is written, not refused.
    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method machines.create: body parameter credentials',
      'method machines.create: body parameter gpu',
      'method machines.create: body parameter spare_gpu',
      'method machines.search: query parameter filter',
      'method machines.upload: body parameter meta',
      // `Template`'s own inline object is written as its params form's struct (`ToolInputSchemaParam`, A).
    ]);
    // Since task 636 B3-v1, v1 writes response inline objects; a body inline object stays refused.
    expect(goWriter.inspect(v1Model).shapes.map(({ description }) => description)).toEqual([
      'method machines.create: body parameter gpu',
    ]);
  });
});
