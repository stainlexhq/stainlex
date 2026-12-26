import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ModelNamingService } from '@stainlex/sdk-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type {
  EndpointTool,
  EndpointToolFile,
} from '../../runtime/mcp-server/src/endpoint-tools.js';
import { buildMcpFileRequest } from '../test-support/mcp-server.spec-support.js';
import { buildModel } from '../test-support/sdk-pipeline.spec-support.js';
import { McpEndpointToolsFileService } from './mcp-endpoint-tools-file.service.js';
import { McpInputSchemaService } from './mcp-input-schema.service.js';
import { McpToolNamingService } from './mcp-tool-naming.service.js';
import { MemberExclusionService } from './member-exclusion.service.js';
import { ParamsFieldNamingService } from './params-field-naming.service.js';
import { ResourceLayoutService } from './resource-layout.service.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

const typeScriptNamingService = new TypeScriptNamingService(new ModelNamingService());
const service = new McpEndpointToolsFileService(
  new ResourceLayoutService(typeScriptNamingService),
  typeScriptNamingService,
  new McpToolNamingService(),
  new McpInputSchemaService(),
);

const memberExclusionService = new MemberExclusionService(new ParamsFieldNamingService());

const scratchDirectory = mkdtempSync(join(tmpdir(), 'stainlex-mcp-endpoint-tools-'));
afterAll(() => {
  rmSync(scratchDirectory, { recursive: true, force: true });
});

const done = 'responses: { "204": { description: Done } }';
const longName = 'archive_every_recording_of_the_previous_calendar_quarter_for_good';
const spec = `
openapi: 3.1.0
info: { title: Acme, version: 1.0.0 }
components:
  securitySchemes: { Key: { type: apiKey, in: header, name: X-Api-Key } }
  schemas:
    Folder:
      type: object
      required: [name]
      properties:
        id: { type: string, readOnly: true }
        name: { type: string }
        parent: { $ref: '#/components/schemas/Folder' }
        children: { type: array, items: { $ref: '#/components/schemas/Folder' } }
paths:
  /videos:
    get: { summary: "Lists\\u0007 the\\u202e videos.\\n\\nSecond line.", ${done} }
    post:
      description: ${'x'.repeat(3000)}
      parameters:
        - { name: X-Trace, in: header, schema: { type: string } }
        - { name: Authorization, in: header, schema: { type: string } }
        - { name: x_api_key, in: header, schema: { type: string } }
        - { name: dry_run, in: query, schema: { type: boolean, default: false } }
      requestBody:
        required: true
        content:
          application/json:
            schema:
              type: object
              required: [title, quality]
              properties:
                zoom: { type: [integer, 'null'], minimum: 1, exclusiveMaximum: 9 }
                quality: { type: string, enum: [low, high], description: How sharp it is. }
                title: { type: string, maxLength: 80, pattern: '^(a+)+$' }
                folder: { $ref: '#/components/schemas/Folder' }
                look: { type: object, required: [hue], properties: { hue: { type: [string, 'null'], enum: [red, blue, null] } } }
      ${done}
  /videos/{id}:
    parameters: [{ name: id, in: path, required: true, schema: { type: string } }]
    put:
      parameters: [{ name: scan, in: query, schema: { type: string } }]
      requestBody:
        content:
          application/json:
            schema: { type: object, properties: { id: { type: string }, scan: { type: boolean }, 'tags[]': { type: string } } }
      ${done}
    delete: { ${done} }
  /videos/{id}/assets:
    parameters: [{ name: id, in: path, required: true, schema: { type: string } }]
    post:
      requestBody:
        content:
          multipart/form-data:
            schema:
              type: object
              required: [file]
              properties:
                file: { type: string, format: binary }
                others: { type: array, items: { type: string, format: binary } }
      ${done}
  /archive: { post: { ${done} } }
  /hidden: { get: { ${done} } }
`;

/** Builds the file's text; the `list` method of the config's `video` resource takes the given extra text. */
async function buildContent(listKeys = ''): Promise<string> {
  const model = await buildModel(
    scratchDirectory,
    spec,
    `
organization: { name: acme }
environments: { production: https://api.acme.example }
client_settings:
  opts: { api_key: { type: string, read_env: ACME_API_KEY, auth: { security_scheme: Key } } }
resources:
  $client: { methods: { ${longName}: post /archive } }
  secrets: { methods: { list: { endpoint: get /hidden, mcp: false } } }
  video:
    mcp: { tags: [media] }
    models: { folder: Folder }
    methods:
      list: { endpoint: get /videos${listKeys} }
      create: post /videos
      update: put /videos/{id}
      delete: { endpoint: 'delete /videos/{id}', mcp: { tool_name: remove_video, description: Removes it., tags: [danger] } }
    subresources: { assets: { methods: { create: 'post /videos/{id}/assets' } } }
targets:
  typescript: { package_name: acme }
`,
  );
  // As the writer hands it on, with a query and a body field of one name told apart.
  const written = memberExclusionService.omitExcludedMembers(model);
  const [file] = await service.buildFiles(buildMcpFileRequest(written));
  expect(file?.path).toBe('packages/mcp-server/src/endpoint-tools.json');
  return file?.content ?? '';
}

describe('McpEndpointToolsFileService (F31, D199, M9 task 770)', () => {
  let content = '';
  let written: EndpointToolFile;

  /** Finds the tool that calls a method. */
  const findTool = (method: string): EndpointTool => {
    const tool = written.tools.find((candidate) => candidate.method === method);
    if (tool === undefined) {
      throw new Error(`no tool calls ${method}`);
    }
    return tool;
  };

  beforeAll(async () => {
    content = await buildContent();
    written = JSON.parse(content) as EndpointToolFile;
  });

  it('names create_video_assets as Stainless did', () => {
    expect(findTool('video.assets.create').name).toBe('create_video_assets');
    expect(findTool('video.list').name).toBe('list_video');
  });

  it('uses the configured tool_name', () => {
    expect(findTool('video.delete')).toMatchObject({
      name: 'remove_video',
      description: 'Removes it.',
      tags: ['media', 'danger'],
    });
  });

  it('cuts long names with a stable hash', async () => {
    const [tool] = written.tools;

    expect(tool?.name).toHaveLength(64);
    expect(tool?.name).toMatch(/^archive_every_recording_[a-z_]+_[\da-f]{6}$/u);
    expect(await buildContent()).toBe(content);
  });

  it('lists no hidden method, and gives each tool what the filters read', () => {
    expect(content).not.toContain('secrets');
    expect(
      written.tools.map(({ resource, operation, annotations }) => [
        resource,
        operation,
        annotations,
      ]),
    ).toEqual([
      ['$client', 'write', {}],
      ['video', 'read', { readOnlyHint: true }],
      ['video', 'write', {}],
      ['video', 'write', { idempotentHint: true }],
      ['video', 'write', { destructiveHint: true }],
      ['video.assets', 'write', {}],
    ]);
  });

  it('takes the description from the spec as data: no hidden character, and not without end', () => {
    expect(findTool('video.list').description).toBe('Lists the videos. Second line.');
    expect(findTool('video.create').description).toHaveLength(1000);
    expect(findTool('video.assets.create').description).toBe('POST /videos/{id}/assets');
  });

  it('orders input properties by the shared field order, and has no credential among them', () => {
    const { inputSchema } = findTool('video.create');

    expect(Object.keys(inputSchema.properties ?? {})).toEqual([
      'dry_run',
      'quality',
      'title',
      'folder',
      'look',
      'zoom',
      'X-Trace',
    ]);
    expect(inputSchema.required).toEqual(['quality', 'title']);
    expect(inputSchema.additionalProperties).toBe(false);
  });

  it('writes enums, null, defaults, limits and nested objects, and no pattern', () => {
    expect(findTool('video.create').inputSchema.properties).toMatchObject({
      dry_run: { type: 'boolean', default: false },
      quality: { type: 'string', enum: ['low', 'high'], description: 'How sharp it is.' },
      zoom: { type: ['integer', 'null'], minimum: 1, exclusiveMaximum: 9 },
      look: {
        type: 'object',
        required: ['hue'],
        properties: { hue: { type: ['string', 'null'], enum: ['red', 'blue', null] } },
      },
    });
    expect(content).not.toContain('pattern');
  });

  it('refers to a recursive model, which is written once, without what only the server sets', () => {
    expect(findTool('video.create').inputSchema.properties).toMatchObject({
      folder: { $ref: '#/$defs/Folder' },
    });
    expect(written.models).toEqual({
      Folder: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          children: { type: 'array', items: { $ref: '#/$defs/Folder' } },
          parent: { $ref: '#/$defs/Folder' },
        },
        required: ['name'],
      },
    });
  });

  it('tells inputs of one name apart by where they travel, and maps them back', () => {
    const tool = findTool('video.update');

    expect(Object.keys(tool.inputSchema.properties ?? {}).sort()).toEqual([
      'body_id',
      'body_scan',
      'path_id',
      'query_scan',
      'tags',
    ]);
    expect(tool.inputSchema.properties).toMatchObject({ path_id: { minLength: 1 } });
    expect(tool.positional).toEqual(['path_id']);
    expect(tool.renamed).toEqual({ body_id: 'id', tags: 'tags[]' });
  });

  it('takes a file as base64 text, and says where the files are', () => {
    const tool = findTool('video.assets.create');

    expect(tool.inputSchema.properties).toMatchObject({
      file: { type: 'object', required: ['data'] },
      others: { type: 'array', items: { type: 'object', required: ['data'] } },
    });
    expect(tool.files).toEqual([['file'], ['others', '*']]);
  });

  it('ends a name that another tool has in a hash, so that no two tools share one', async () => {
    const { tools } = JSON.parse(
      await buildContent(', mcp: { tool_name: create_video }'),
    ) as EndpointToolFile;
    const names = tools.map(({ name }) => name);

    expect(names).toContain('create_video');
    expect(names).toContainEqual(expect.stringMatching(/^create_video_[\da-f]{6}$/u));
    expect(new Set(names).size).toBe(names.length);
  });

  it('never takes the name of a tool of the server itself', async () => {
    const content = await buildContent(', mcp: { tool_name: execute }');

    expect(content).toMatch(/"name":"execute_[\da-f]{6}"/u);
  });
});
