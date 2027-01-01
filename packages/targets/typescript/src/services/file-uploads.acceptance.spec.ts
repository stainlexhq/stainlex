import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { createConfigModule } from '@stainlex/config';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { createOpenapiModule, NodeRemoteDocumentFetcher } from '@stainlex/openapi';
import { createSdkModelModule, type ISdkModel } from '@stainlex/sdk-model';
import { createSourcePositionsModule } from '@stainlex/source-positions';
import { type IOutputFile, UnwritableShapeKind } from '@stainlex/writer-kit';
import { afterAll, describe, expect, it } from 'vitest';

import { createTypescriptModule } from '../typescript.module.js';
import { compileStrictly } from '../test-support/typescript-compile.spec-support.js';
import { requireShape } from './unwritable-shape.spec-support.js';

const context = { generatorVersion: '0.0.0-test', sdkJson: null, dependencyReleases: new Map() };
const { yamlSourceService } = createSourcePositionsModule();
const configModule = createConfigModule(yamlSourceService);
const openapiModule = createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null));
const { sdkModelBuilderService, modelNamingService } = createSdkModelModule(
  openapiModule,
  configModule,
);
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'stainlex-file-uploads-'));

/** The repository root, whose TypeScript compiler builds the SDK as CommonJS. */
const repositoryRoot = fileURLToPath(new URL('../../../../../', import.meta.url));

/** The package name the generated tests import. */
const packageName = 'acme';

afterAll(() => {
  rmSync(temporaryDirectory, { recursive: true, force: true });
});

/**
 * The acme upload fixture (F15): a multipart upload with a file, a list and a header, a PDF download,
 * an octet-stream and a text body, a text response and a form-urlencoded body.
 */
const uploadsSpec = `openapi: 3.1.0
info: { title: Uploads, version: 1.0.0 }
components:
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
security: [{ BearerAuth: [] }]
paths:
  /files:
    post:
      parameters:
        - { name: x-purpose, in: header, schema: { type: string } }
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema:
              type: object
              required: [file]
              properties:
                file: { type: string, format: binary }
                attachments: { type: array, items: { type: string, format: binary } }
                tags: { type: array, items: { type: string } }
                title: { type: string }
      responses:
        '200': { description: ok, content: { application/json: { schema: { type: object, properties: { id: { type: string } } } } } }
  /files/{file_id}/content:
    get:
      parameters:
        - { name: file_id, in: path, required: true, schema: { type: string } }
      responses:
        '200': { description: ok, content: { application/pdf: { schema: { type: string, format: binary } } } }
  /files/raw:
    put:
      requestBody:
        required: true
        content: { application/octet-stream: { schema: { type: string, format: binary } } }
      responses: { '204': { description: ok } }
  /objects/{key}:
    put:
      parameters:
        - { name: key, in: path, required: true, schema: { type: string } }
        - { name: Content-Type, in: header, schema: { type: string } }
        - { name: Content-Length, in: header, schema: { type: integer } }
        - { name: x-storage-class, in: header, schema: { type: string } }
      requestBody:
        required: true
        content: { application/octet-stream: { schema: { type: string, format: binary } } }
      responses: { '204': { description: ok } }
  /workers/{name}:
    put:
      parameters:
        - { name: name, in: path, required: true, schema: { type: string } }
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema: { type: object, required: [metadata], properties: { metadata: { type: object, properties: { main_module: { type: string } } }, script: { type: string, format: binary } } }
      responses: { '204': { description: ok } }
  /workspaces/{workspace_id}/files:
    post:
      parameters:
        - { name: workspace_id, in: path, required: true, schema: { type: string } }
        - { name: dry_run, in: query, schema: { type: boolean } }
        - { name: X-Trace-Id, in: header, schema: { type: string } }
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema: { type: object, required: [file], properties: { file: { type: string, format: binary }, title: { type: string } } }
      responses: { '204': { description: ok } }
  /convert:
    post:
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema: { type: object, required: [files], properties: { files: { type: array, items: { type: string, format: binary } } } }
      responses: { '204': { description: ok } }
  /logos:
    post:
      requestBody:
        required: true
        content:
          application/x-www-form-urlencoded:
            schema: { type: object, properties: { image: { type: string } } }
      responses: { '204': { description: ok } }
  /captures/{capture_id}:
    get:
      parameters:
        - { name: capture_id, in: path, required: true, schema: { type: string } }
      responses:
        '200': { description: ok, content: { application/vnd.tcpdump.pcap: {} } }
  /scripts/content:
    get:
      responses:
        '200': { description: ok, content: { string: { schema: { type: string } } } }
  /notes:
    get:
      responses:
        '200': { description: ok, content: { text/plain: { schema: { type: string } } } }
    put:
      requestBody:
        required: true
        content: { text/plain: { schema: { type: string } } }
      responses: { '204': { description: ok } }
  /forms:
    post:
      requestBody:
        required: true
        content:
          application/x-www-form-urlencoded:
            schema: { type: object, required: [name], properties: { name: { type: string }, count: { type: integer } } }
      responses: { '204': { description: ok } }
  /avatar:
    post:
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema: { type: object, required: [image], properties: { image: { type: string, format: binary } } }
      responses: { '204': { description: ok } }
    put:
      requestBody:
        required: true
        content: { application/octet-stream: { schema: { type: string, format: binary } } }
      responses: { '204': { description: ok } }
  /files/search:
    post:
      parameters:
        - { name: after, in: query, schema: { type: string } }
      requestBody:
        required: true
        content:
          multipart/form-data:
            schema: { type: object, required: [sample], properties: { sample: { type: string, format: binary } } }
      responses:
        '200':
          description: ok
          content:
            application/json:
              schema: { type: object, required: [data], properties: { data: { type: array, items: { type: object, properties: { id: { type: string } } } }, next_cursor: { type: string } } }
  /events:
    get:
      responses:
        '200': { description: ok, content: { text/event-stream: { schema: { type: string } } } }
  /lines:
    post:
      requestBody:
        required: true
        content: { application/x-ndjson: { schema: { type: object, properties: { a: { type: string } } } } }
      responses: { '204': { description: ok } }
  /optional-lines:
    post:
      requestBody:
        content: { application/x-ndjson: { schema: { type: object, properties: { a: { type: string } } } } }
      responses: { '204': { description: ok } }
  /jsonl:
    post:
      requestBody:
        content: { application/jsonl: { schema: { type: object, properties: { a: { type: string } } } } }
      responses: { '204': { description: ok } }
`;

/** The methods every build binds; `/jsonl` and `/optional-lines` are bound only by the build that checks its refusal. */
const uploadsMethods = [
  '      upload: post /files',
  '      upload_scoped: { endpoint: "post /workspaces/{workspace_id}/files", positional_params: [] }',
  '      download: get /files/{file_id}/content',
  '      read_script: get /scripts/content',
  '      put_object: put /objects/{key}',
  '      put_worker: put /workers/{name}',
  '      convert: post /convert',
  '      add_logo: post /logos',
  '      read_capture: get /captures/{capture_id}',
  '      put_raw: put /files/raw',
  '      lines: post /lines',
  '      read_note: get /notes',
  '      write_note: put /notes',
  '      submit_form: post /forms',
];

/** The `$client` methods every build binds unless a test names its own. */
const clientMethods = ['      upload_avatar: post /avatar'];

/**
 * Builds the upload fixture's SDK model through the real pipeline.
 *
 * @param extraConfigLines - lines appended to the config, ending without a newline; none by default.
 * @param boundClientMethods - the `$client` method lines; `clientMethods` by default.
 * @returns the SDK model.
 */
async function buildModel(
  extraConfigLines: readonly string[] = [],
  boundClientMethods: readonly string[] = clientMethods,
): Promise<ISdkModel> {
  const directory = mkdtempSync(join(temporaryDirectory, 'build-'));
  const specPath = join(directory, 'openapi.yml');
  const configPath = join(directory, 'stainless.yml');
  writeFileSync(specPath, uploadsSpec);
  writeFileSync(
    configPath,
    [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      'client_settings:',
      '  opts:',
      '    token: { type: string, auth: { security_scheme: BearerAuth } }',
      'targets:',
      `  typescript: { package_name: ${packageName} }`,
      'resources:',
      '  $client:',
      '    methods:',
      ...boundClientMethods,
      '  files:',
      '    methods:',
      ...uploadsMethods,
      ...extraConfigLines,
      '',
    ].join('\n'),
  );
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const configDocument = configModule.configLoaderService.load(configPath, collector);
  const config = configModule.configValidationService.validate(configDocument, collector);
  const spec = await openapiModule.specLoaderService.load(
    {
      specPaths: [specPath],
      allowRemoteRefs: false,
      readPaths: [],
      transforms: [],
      configPositions: null,
    },
    collector,
  );
  if (config === null || spec === null) {
    throw new Error('the uploads spec did not load');
  }
  return sdkModelBuilderService.build(
    {
      spec,
      configDocument,
      config,
      editions: configModule.editionService.resolve(config, collector, configDocument.positions),
      extensionScanTargets: { enabledTargets: ['typescript'], generatedTargets: ['typescript'] },
      reservedTypeNames: ['Array', 'Record'],
    },
    collector,
  );
}

/** The content of one written file, which must exist. */
function contentOf(files: readonly IOutputFile[], path: string): string {
  const file = files.find((candidate) => candidate.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

/**
 * Collapses whitespace and drops trailing commas, so an assertion does not depend on how Prettier
 * wraps a call.
 */
function squash(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/,\s*([)\]}])/g, ' $1')
    .replace(/([([])\s+/g, '$1')
    .replace(/\s+([)\]])/g, '$1')
    .replace(/\s+}/g, ' }');
}

/**
 * Builds the SDK as CommonJS with tsc, as a consumer's bundler or `require` loads it.
 *
 * @param files - the writer's output.
 * @returns the file URL of the built root index, `dist/index.js`.
 */
function buildCommonJs(files: readonly IOutputFile[]): string {
  const directory = mkdtempSync(join(temporaryDirectory, 'cjs-'));
  for (const file of files.filter(({ path }) => path.startsWith('src/'))) {
    const target = join(directory, file.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.content);
  }
  const compile = spawnSync(
    process.execPath,
    [
      join(repositoryRoot, 'node_modules/typescript/bin/tsc'),
      '--outDir',
      join(directory, 'dist'),
      '--module',
      'commonjs',
      '--moduleResolution',
      'node',
      '--target',
      'es2020',
      '--lib',
      'es2020',
      '--types',
      'node',
      '--typeRoots',
      join(repositoryRoot, 'node_modules/@types'),
      '--skipLibCheck',
      '--rootDir',
      join(directory, 'src'),
      join(directory, 'src/index.ts'),
    ],
    { encoding: 'utf8' },
  );
  if (compile.status !== 0) {
    throw new Error(`the CommonJS build failed: ${compile.stdout}${compile.stderr}`);
  }
  return pathToFileURL(join(directory, 'dist/index.js')).href;
}

/**
 * Runs an ES module script in a separate Node process with the built SDK imported as `sdk`.
 *
 * @param indexUrl - the file URL of the built root index.
 * @param script - the script, which may `await` and writes what it reads to stdout.
 * @returns what the process wrote, stdout then stderr.
 */
function runWithSdk(indexUrl: string, script: string): string {
  const probe = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const sdk = await import(${JSON.stringify(indexUrl)}); ${script}`,
    ],
    { encoding: 'utf8' },
  );
  return `${probe.stdout}${probe.stderr}`;
}

describe('uploads, binary and text bodies and responses (F15, M2b task 69)', () => {
  it('an upload method writes multipartFormRequestOptions and file: Uploadable', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const resource = squash(contentOf(files, 'src/resources/files.ts'));

    expect(resource).toContain('file: Uploadable;');
    expect(resource).toContain('attachments?: Array<Uploadable>;');
    expect(resource).toContain(
      "multipartFormRequestOptions({ body, ...options, headers: buildHeaders([{ ...(xPurpose?.toString() != null ? { 'x-purpose': xPurpose?.toString() } : undefined) }, options?.headers]) }, this._client)",
    );
    expect(resource).not.toContain("'Content-Type': 'multipart/form-data'");
    expect(resource).toContain("import { type Uploadable } from '../core/uploads';");
    expect(resource).toContain(
      "import { multipartFormRequestOptions } from '../internal/uploads';",
    );
  });

  it('a download method returns APIPromise<Response> with __binaryResponse and Accept application/pdf', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const resource = squash(contentOf(files, 'src/resources/files.ts'));

    expect(resource).toContain(
      'download(fileID: string, options?: RequestOptions): APIPromise<Response> {',
    );
    expect(resource).toContain(
      "{ ...options, headers: buildHeaders([{ Accept: 'application/pdf' }, options?.headers]), __binaryResponse: true }",
    );
  });

  it('a response media type that is not type/subtype sends Accept */*, which Prism answers, never the key itself (task 138)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const resource = squash(contentOf(files, 'src/resources/files.ts'));

    expect(resource).toContain("headers: buildHeaders([{ Accept: '*/*' }, options?.headers])");
    expect(resource).not.toContain("Accept: 'string'");
  });

  it('a Content-Type or Content-Length header parameter is left out of the tests, so the body the runtime sends is framed as it is (task 138)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const test = squash(contentOf(files, 'tests/api-resources/files.test.ts'));

    expect(test).toContain("'x-storage-class': 'x-storage-class'");
    expect(test).not.toContain("'Content-Type': 'Content-Type'");
    expect(test).not.toContain("'Content-Length': 0");
  });

  it('skips the tests the mock cannot answer, and keeps those it can (task 138)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const test = squash(contentOf(files, 'tests/api-resources/files.test.ts'));

    // A required multipart object or array is renamed by its bracketed parts (metadata[main_module], files[]).
    expect(test).toContain("test.skip('putWorker: only required params'");
    expect(test).toContain("test.skip('convert: required and optional params'");
    // A required form body with no required field is sent empty by the first test only.
    expect(test).toContain("test.skip('addLogo: only required params'");
    expect(test).toContain("test('addLogo: required and optional params'");
    // A pcap body with no string schema has no serializer in the mock.
    expect(test).toContain("test.skip('readCapture: only required params'");
    // The shapes the mock answers keep their tests.
    expect(test).toContain("test('upload: only required params'");
    expect(test).toContain("test('download: only required params'");
    expect(test).toContain("test('submitForm: only required params'");
    // A binary download whose schema is a string has a body the mock can send.
    expect(test).toContain("test('readScript: only required params'");
  });

  it('keeps the tests of a required file array under multipart array_format repeat, which keeps the part name (task 138 fix 3 review)', async () => {
    const files = await typeScriptWriter.write(
      await buildModel(['multipart_settings: { array_format: repeat }']),
      context,
    );
    const test = squash(contentOf(files, 'tests/api-resources/files.test.ts'));

    expect(test).toContain("test('convert: only required params'");
    expect(test).toContain("test.skip('putWorker: only required params'");
  });

  it('hypeman-ts-22f83f9d createFromArchive: an octet-stream body takes text, bytes, a Blob or an Uploadable, with its Content-Type (H-M7 4)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const resource = squash(contentOf(files, 'src/resources/files.ts'));

    expect(resource).toContain(
      'putRaw(body: string | ArrayBuffer | ArrayBufferView | Blob | DataView | Uploadable, options?: RequestOptions): APIPromise<void> {',
    );
    expect(resource).toContain(
      "{ body, ...options, headers: buildHeaders([{ 'Content-Type': 'application/octet-stream', Accept: '*/*' }, options?.headers]) }",
    );
  });

  it('hypeman-ts-22f83f9d createFromArchive: a caller passes a raw body as a string, a buffer, a view, a Blob or a file', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const caller: IOutputFile = {
      path: 'src/caller.ts',
      content: `import type Client from './index';
export async function send(client: Client, file: File, view: DataView): Promise<void> {
  await client.files.putRaw('text');
  await client.files.putRaw(new ArrayBuffer(1));
  await client.files.putRaw(new Uint8Array(1));
  await client.files.putRaw(view);
  await client.files.putRaw(new Blob(['text']));
  await client.files.putRaw(file);
  await client.files.putRaw(new Response('text'));
}
`,
    };

    expect(compileStrictly([...files, caller], temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('a text/plain response is APIPromise<string>, and a text/plain body is body: string', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const resource = squash(contentOf(files, 'src/resources/files.ts'));

    expect(resource).toContain('readNote(options?: RequestOptions): APIPromise<string> {');
    expect(resource).toContain(
      "headers: buildHeaders([{ Accept: 'text/plain' }, options?.headers])",
    );
    expect(resource).toContain(
      'writeNote(body: string, options?: RequestOptions): APIPromise<void> {',
    );
    expect(resource).toContain(
      "buildHeaders([{ 'Content-Type': 'text/plain', Accept: '*/*' }, options?.headers])",
    );
  });

  it('a form-urlencoded body is sent as the stringifyQuery string, as the reference SDK sends it', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const resource = squash(contentOf(files, 'src/resources/files.ts'));

    expect(resource).toContain('body: stringifyQuery(body, queryFormat)');
    expect(resource).toContain(
      "buildHeaders([{ 'Content-Type': 'application/x-www-form-urlencoded', Accept: '*/*' }, options?.headers])",
    );
    expect(resource).toContain(
      "import { queryFormat, stringifyQuery } from '../internal/utils/query';",
    );
  });

  it('an ndjson body is sent raw, and takes what an octet-stream one does, with the x-ndjson Content-Type (CF-TS indexes.ts:210-223)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const resource = squash(contentOf(files, 'src/resources/files.ts'));

    expect(resource).toContain(
      'lines(body: string | ArrayBuffer | ArrayBufferView | Blob | DataView | Uploadable, options?: RequestOptions): APIPromise<void> {',
    );
    expect(resource).toContain(
      "{ body, ...options, headers: buildHeaders([{ 'Content-Type': 'application/x-ndjson', Accept: '*/*' }, options?.headers]) }",
    );
  });

  it('a JSON Lines body that is not NDJSON is still refused, owner F15 (M3)', async () => {
    const model = await buildModel(['      jsonl: post /jsonl']);
    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.nonJsonRequestBody,
      ),
    ).toMatchObject({
      owner: 'F15 (M3)',
      description: 'method files.jsonl: request body sent as application/jsonl',
    });
  });

  it('an optional NDJSON body is refused, because only required ones have evidence (CF-TS indexes.ts:210-223)', async () => {
    const model = await buildModel(['      optional_lines: post /optional-lines']);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.nonJsonRequestBody,
      ),
    ).toMatchObject({
      owner: 'F15 (M3)',
      description:
        'method files.optional_lines: request body sent as application/x-ndjson (an optional NDJSON body has no evidence)',
    });
  });

  it('refuses a paginated multipart method, whose page request cannot carry a form (F15)', async () => {
    const model = await buildModel([
      '      search: { endpoint: post /files/search, paginated: true }',
      'pagination:',
      '  - name: cursor_page',
      '    type: cursor',
      '    request:',
      '      after: { type: string, x-stainless-pagination-property: { purpose: next_cursor_param } }',
      '    response:',
      '      data: { type: array, x-stainless-pagination-property: { purpose: items } }',
      '      next_cursor: { type: string, x-stainless-pagination-property: { purpose: next_cursor_field } }',
    ]);

    expect(
      requireShape(
        typeScriptWriter.findUnwritableShapes(model),
        UnwritableShapeKind.paginatedMultipartBody,
      ),
    ).toMatchObject({
      owner: 'F15 (M3)',
      description:
        'method files.search: paginated request body sent as multipart/form-data, which the page request does not encode',
    });
  });

  it('writes an event stream without a streaming block as an always-streaming method of its event type (H5, against MB-2), and one with a block as a Stream (F14)', async () => {
    // hypeman-ts `instances.logs` has no block: `APIPromise<Stream<InstanceLogsResponse>>`,
    // `stream: true`, and `InstanceLogsResponse = string` (src/resources/instances/instances.ts:128-139,790@22f83f9d).
    const plain = await buildModel(['      events: get /events']);
    const streamed = await buildModel([
      '      events: { endpoint: get /events, streaming: { param_discriminator: null } }',
    ]);
    const resource = squash(
      contentOf(await typeScriptWriter.write(plain, context), 'src/resources/files.ts'),
    );

    expect(typeScriptWriter.findUnwritableShapes(plain)).toEqual([]);
    expect(resource).toContain(
      'events(options?: RequestOptions): APIPromise<Stream<FileEventsResponse>> {',
    );
    expect(resource).toContain(
      "{ ...options, headers: buildHeaders([{ Accept: 'text/event-stream' }, options?.headers]), stream: true }",
    );
    expect(resource).toContain('export type FileEventsResponse = string;');
    expect(typeScriptWriter.findUnwritableShapes(streamed)).toEqual([]);
    expect(
      squash(contentOf(await typeScriptWriter.write(streamed, context), 'src/resources/files.ts')),
    ).toContain('events(options?: RequestOptions): APIPromise<Stream<');
  });

  it('inspects an upload in full: its tests send a file through toFile and nothing is refused', async () => {
    const model = await buildModel();
    const files = await typeScriptWriter.write(model, context);
    const tests = squash(contentOf(files, 'tests/api-resources/files.test.ts'));

    expect(typeScriptWriter.findUnwritableShapes(model)).toEqual([]);
    expect(tests).toContain("import Acme, { toFile } from 'acme';");
    expect(tests).toContain("file: await toFile(Buffer.from('# my file contents'), 'README.md')");
    expect(tests).toContain(
      "client.files.putRaw(await toFile(Buffer.from('# my file contents'), 'README.md'))",
    );
  });

  it('the root index exports toFile, which a CommonJS import() finds', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);

    expect(contentOf(files, 'src/index.ts')).toContain(
      "export { type Uploadable, toFile } from './core/uploads';",
    );
    expect(runWithSdk(buildCommonJs(files), 'process.stdout.write(typeof sdk.toFile);')).toBe(
      'function',
    );
  });

  it('a form-urlencoded body goes on the wire with a space as %20, as the reference SDK sends it', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const script = [
      'let sent;',
      'const fetch = async (url, init) => {',
      "  sent = new Headers(init.headers).get('content-type') + ' ' + init.body;",
      '  return new Response(null, { status: 204 });',
      '};',
      'const Client = sdk.default.default ?? sdk.default;',
      "const client = new Client({ token: 't', fetch, maxRetries: 0 });",
      "await client.files.submitForm({ name: 'a b~', count: 2 });",
      'process.stdout.write(sent);',
    ].join(' ');

    expect(runWithSdk(buildCommonJs(files), script)).toBe(
      'application/x-www-form-urlencoded name=a%20b~&count=2',
    );
  });

  it('a path, a query and a header parameter beside an upload are no form fields (F46, T1)', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);
    const script = [
      'let sent;',
      'const fetch = async (url, init) => {',
      "  sent = [new URL(url).pathname + new URL(url).search, new Headers(init.headers).get('x-trace-id'), [...init.body.keys()].join()].join(' ');",
      '  return new Response(null, { status: 204 });',
      '};',
      'const Client = sdk.default.default ?? sdk.default;',
      "const client = new Client({ token: 't', fetch, maxRetries: 0 });",
      "const file = await sdk.toFile(Buffer.from('x'), 'a.txt');",
      "await client.files.uploadScoped({ workspace_id: 'w1', dry_run: true, 'X-Trace-Id': 't1', file, title: 'a' });",
      'process.stdout.write(sent);',
    ].join(' ');

    expect(runWithSdk(buildCommonJs(files), script)).toBe(
      '/workspaces/w1/files?dry_run=true t1 file,title',
    );
  });

  it('a $client method with a positional file imports Uploadable into client.ts, and compiles', async () => {
    const model = await buildModel([], [...clientMethods, '      replace_avatar: put /avatar']);
    const files = await typeScriptWriter.write(model, context);

    expect(contentOf(files, 'src/client.ts')).toContain(
      "import { type Uploadable } from './core/uploads';",
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });

  it('the acme upload fixture compiles under the SDK flags, its tests and a $client upload included', async () => {
    const files = await typeScriptWriter.write(await buildModel(), context);

    expect(squash(contentOf(files, 'src/client.ts'))).toContain(
      "multipartFormRequestOptions({ body, ...options, headers: buildHeaders([{ Accept: '*/*' }, options?.headers]) }, this)",
    );
    // `upload_avatar`'s file sits inside its params, whose type is in `top-level.ts`.
    expect(contentOf(files, 'src/client.ts')).not.toContain('type Uploadable');
    expect(contentOf(files, 'src/resources/top-level.ts')).toContain(
      "import { type Uploadable } from '../core/uploads';",
    );
    expect(compileStrictly(files, temporaryDirectory, packageName)).toEqual({
      status: 0,
      output: '',
    });
  });
});
