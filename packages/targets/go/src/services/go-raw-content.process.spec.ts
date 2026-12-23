import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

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
const execFileText = promisify(execFile);
const toolchain = new ToolchainService(new EnvService());
const context = { generatorVersion: '0.0.0-test' };

/** The shared conformance fixtures, of which the uploads ones (F15) are copied. */
const fixturesDirectory = join(repositoryRoot, 'packages/conformance/fixtures');

/** The bytes the scripted server sends for a download: 0..255 repeated, 300 000 of them. */
const downloadBytes = Buffer.from(Array.from({ length: 300_000 }, (_value, index) => index % 256));

/** The Go target a narrowed fixture gets, on v2 unless `enable_v2` is left off. */
const goTarget = (isV2: boolean): string =>
  `  go: { package_name: acme, options: { go_module_path_override: example.invalid/uploads-go${isV2 ? ', enable_v2: true' : ''} } }\n`;

/**
 * Narrows the uploads fixture's config to the raw-content methods of `files` (`download`,
 * `put_raw`, `put_note`, `summary`), with a Go target: its `upload` and `forms.submit` hold shapes
 * Go refuses on every surface (an optional single file, a multipart list, an inline object, a
 * form-encoded body), and the pipeline does not build a fixture with a refused shape.
 *
 * @param config - the fixture's `stainless.yml`.
 * @param isV2 - whether the Go target selects v2.
 * @returns the narrowed config.
 */
function selectRawContent(config: string, isV2: boolean): string {
  return [
    config.slice(0, config.indexOf('resources:')),
    'resources:\n  files:\n    models: { stored_file: StoredFile }\n    methods:\n',
    '      download: get /files/{file_id}/content\n',
    '      put_raw: put /files/{file_id}/raw\n',
    '      put_note: put /files/{file_id}/note\n',
    '      summary: get /files/{file_id}/summary\n',
    `targets:\n${goTarget(isV2)}`,
  ].join('');
}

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

/** One request the scripted server received. */
interface IRawContentRequest {
  /** `<METHOD> <path>`. */
  target: string;
  /** Its `Accept` header. */
  accept: string;
  /** Its `Content-Type` header, or none. */
  contentType: string;
  /** Its body. */
  body: Buffer;
}

describe('raw request bodies and raw responses on v2, and the indices query format (M5b task 457)', () => {
  const { yamlSourceService } = createSourcePositionsModule();
  const { modelNamingService } = createSdkModelModule(
    createOpenapiModule(yamlSourceService, new NodeRemoteDocumentFetcher(null)),
    createConfigModule(yamlSourceService),
  );
  const { goWriter, goConformanceDriver } = createGoModule(modelNamingService);
  const received: IRawContentRequest[] = [];
  let root: string;
  let server: Server;
  let serverOrigin: string;

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), 'stainlex-go-raw-content-'));
    server = createServer((request: IncomingMessage, response: ServerResponse) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const target = `${request.method ?? ''} ${request.url ?? ''}`;
        received.push({
          target,
          accept: request.headers.accept ?? '',
          contentType: request.headers['content-type'] ?? '',
          body: Buffer.concat(chunks),
        });
        if (target === 'GET /files/file_hang/content') {
          // Sends twice the bytes a cut download reads, then holds the response open, as
          // f15-acceptance-5's server does: only a client that streams can finish.
          response.setHeader('content-type', 'application/pdf');
          response.write(downloadBytes.subarray(0, 131_072));
          return;
        }
        if (target.endsWith('/content')) {
          response.setHeader('content-type', 'application/pdf');
          response.end(downloadBytes);
          return;
        }
        if (target.endsWith('/summary')) {
          response.setHeader('content-type', 'text/plain');
          response.end('a short summary');
          return;
        }
        response.setHeader('content-type', 'application/json');
        response.end('{"id":"file_1"}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    serverOrigin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Builds the model of a copy of the uploads fixture, its config edited.
   *
   * @param name - the copy's folder under the scratch root.
   * @param editConfig - the config edit.
   * @param fixture - the conformance fixture copied, `uploads` by default.
   * @param editSpec - the spec edit, none by default.
   * @returns the copy's folder and its model.
   */
  async function buildUploadsModel(
    name: string,
    editConfig: (config: string) => string,
    fixture = 'uploads',
    editSpec: (spec: string) => string = (spec) => spec,
  ): Promise<{ fixtureDirectory: string; model: ISdkModel }> {
    const fixtureDirectory = join(root, name);
    cpSync(join(fixturesDirectory, fixture), fixtureDirectory, { recursive: true });
    const configPath = join(fixtureDirectory, 'stainless.yml');
    writeFileSync(configPath, editConfig(readFileSync(configPath, 'utf8')));
    const specPath = join(fixtureDirectory, 'openapi.yml');
    writeFileSync(specPath, editSpec(readFileSync(specPath, 'utf8')));
    return { fixtureDirectory, model: await buildFixtureModel(fixtureDirectory, ['go']) };
  }

  it(
    'writes Download and Summary as *http.Response and the raw bodies as io.Reader, as snapshotted; the SDK is gofmt-clean and vets',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const { model } = await buildUploadsModel('sdk-v2', (config) =>
        selectRawContent(config, true),
      );
      const files = await goWriter.write(model, context);
      const directory = join(root, 'sdk-v2-out');
      writeTree(directory, files);

      expect(goWriter.inspect(model).shapes).toEqual([]);
      expect(files.find(({ path }) => path === 'file.go')?.content).toMatchSnapshot('file.go');
      expect(await goWriter.write(model, context)).toEqual(files);
      expect(listUnformattedGoFiles(toolchain, directory)).toEqual([]);
      await expect(runGoOffline(directory, ['vet', './...'])).resolves.toBeTypeOf('string');
    },
  );

  it(
    'the driver sends each raw body with its media type, reads a text response, and writes a download to disk, whole or cut at readBytes',
    { timeout: goColdBuildTimeoutMs },
    async () => {
      requireGoModuleCache(repositoryRoot);
      const { model } = await buildUploadsModel('driver-v2', (config) =>
        selectRawContent(config, true),
      );
      const directory = join(root, 'driver-v2-out');
      writeTree(
        join(directory, goConformanceDriver.sdkDirectoryName),
        await goWriter.write(model, context),
      );
      writeTree(directory, goConformanceDriver.files(model));
      for (const { args, env = [] } of goConformanceDriver.prepareCommands()) {
        await runGoOffline(
          directory,
          args,
          Object.fromEntries(env.map(({ name, value }) => [name, value])),
        );
      }
      const rawFilePath = join(directory, 'raw.bin');
      writeFileSync(rawFilePath, Buffer.from([0, 1, 2, 255]));
      const inputPath = join(directory, 'input.json');
      const reportPath = join(directory, 'report.json');
      writeFileSync(
        inputPath,
        JSON.stringify({
          serverOrigin,
          fixtureHostSuffix: '.conformance.invalid',
          clientOptions: {},
          calls: [
            {
              target: 'files.put_raw',
              args: {
                file_id: 'file_1',
                body: { $file: { path: rawFilePath, name: 'raw.bin', source: 'bytes' } },
              },
              mode: 'await',
            },
            {
              target: 'files.put_note',
              args: { file_id: 'file_1', body: 'a short note' },
              mode: 'await',
            },
            { target: 'files.summary', args: { file_id: 'file_1' }, mode: 'await' },
            { target: 'files.download', args: { file_id: 'file_1' }, mode: 'downloadToFile' },
            {
              target: 'files.download',
              args: { file_id: 'file_1' },
              mode: 'downloadToFile',
              readBytes: 65_536,
            },
            {
              target: 'files.put_note',
              args: { file_id: 'file_1', body: 'n' },
              mode: 'downloadToFile',
            },
            {
              target: 'files.download',
              args: { file_id: 'file_hang' },
              mode: 'downloadToFile',
              readBytes: 65_536,
            },
          ],
        }),
      );
      received.length = 0;
      const { command, args } = goConformanceDriver.runCommand(directory);
      await execFileText(command, [...args, inputPath, reportPath], { timeout: 60_000 });
      const report = JSON.parse(readFileSync(reportPath, 'utf8')) as Record<string, unknown>;
      const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

      expect(report).toMatchObject({
        faults: [
          'call 5: the Go driver does not run the downloadToFile mode on files.put_note, whose response is not raw',
        ],
        outcomes: [
          { result: { id: 'file_1' } },
          { result: { id: 'file_1' } },
          { result: 'a short summary' },
          { result: { bytesWritten: 300_000, sha256: sha256(downloadBytes) } },
          { result: { bytesWritten: 65_536, sha256: sha256(downloadBytes.subarray(0, 65_536)) } },
          {},
          { result: { bytesWritten: 65_536, sha256: sha256(downloadBytes.subarray(0, 65_536)) } },
        ],
      });
      expect(
        received
          .slice(0, 4)
          .map(({ target, accept, contentType }) => ({ target, accept, contentType })),
      ).toEqual([
        {
          target: 'PUT /files/file_1/raw',
          accept: 'application/json',
          contentType: 'application/octet-stream',
        },
        { target: 'PUT /files/file_1/note', accept: 'application/json', contentType: 'text/plain' },
        { target: 'GET /files/file_1/summary', accept: 'text/plain', contentType: '' },
        { target: 'GET /files/file_1/content', accept: 'application/binary', contentType: '' },
      ]);
      expect([...(received[0]?.body ?? [])]).toEqual([0, 1, 2, 255]);
      expect(received[1]?.body.toString('utf8')).toBe('a short note');
    },
  );

  it('writes the raw-content methods of uploads-repeat as those of uploads', async () => {
    const uploads = await buildUploadsModel('sdk-uploads', (config) =>
      selectRawContent(config, true),
    );
    const repeat = await buildUploadsModel(
      'sdk-uploads-repeat',
      (config) => selectRawContent(config, true),
      'uploads-repeat',
    );

    expect(goWriter.inspect(repeat.model).shapes).toEqual([]);
    expect(await goWriter.write(repeat.model, context)).toEqual(
      await goWriter.write(uploads.model, context),
    );
  });

  it('refuses a raw body whose argument name a path parameter takes', async () => {
    const { model } = await buildUploadsModel(
      'raw-body-clash',
      (config) =>
        selectRawContent(config, true).replace('put /files/{file_id}/raw', 'put /files/{body}/raw'),
      'uploads',
      (spec) =>
        spec
          .replace('/files/{file_id}/raw:', '/files/{body}/raw:')
          .replace(
            '      operationId: putRawFile\n      parameters:\n        - name: file_id',
            '      operationId: putRawFile\n      parameters:\n        - name: body',
          ),
    );

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toContainEqual(
      expect.stringContaining('raw body body'),
    );
  });

  it.each([
    [
      'v1',
      false,
      [
        'method files.download: its response',
        'method files.put_note: a named whole body',
        'method files.put_note: body parameter body',
        'method files.put_raw: a named whole body',
        'method files.put_raw: body parameter body',
        'method files.summary: its response',
        'method files.upload: body parameter file',
        'method files.upload: body parameter meta',
        'method files.upload: body parameter purpose',
        'method files.upload: body parameter tags',
        'method forms.submit: body parameter purpose',
        'method forms.submit: body parameter tags',
      ],
    ],
    [
      'v2',
      true,
      [
        'method files.upload: body parameter file',
        'method files.upload: body parameter meta',
        'method files.upload: body parameter tags',
        'method forms.submit: body parameter purpose',
        'method forms.submit: body parameter tags',
      ],
    ],
  ])(
    'refuses the same shapes of the whole uploads and uploads-repeat fixtures on %s: an optional single file, a multipart list and inline object, a form-encoded body',
    async (surface, isV2, refused) => {
      const addGoTarget = (config: string): string =>
        config.replace(/^targets:\n.*$/ms, `targets:\n${goTarget(isV2)}`);
      const uploads = await buildUploadsModel(`whole-uploads-${surface}`, addGoTarget);
      const repeat = await buildUploadsModel(
        `whole-uploads-repeat-${surface}`,
        addGoTarget,
        'uploads-repeat',
      );
      const describeShapes = (model: ISdkModel): string[] =>
        goWriter.inspect(model).shapes.map(({ description }) => description);

      expect(describeShapes(uploads.model)).toEqual(refused);
      expect(describeShapes(repeat.model)).toEqual(describeShapes(uploads.model));
    },
  );

  it.each([false, true])(
    'refuses a JSON-encoded multipart part (enable_v2 %s): no pin shows one',
    async (isV2) => {
      const { model } = await buildUploadsModel(
        `json-part-${String(isV2)}`,
        (config) => config.replace(/^targets:\n.*$/ms, `targets:\n${goTarget(isV2)}`),
        'uploads',
        (spec) =>
          spec.replace(
            '          multipart/form-data:\n',
            '          multipart/form-data:\n            encoding: { meta: { contentType: application/json } }\n',
          ),
      );

      expect(model.resources[0]?.methods[0]?.jsonEncodedParts).toEqual(['meta']);
      expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toContain(
        'method files.upload: JSON-encoded multipart parts',
      );
    },
  );

  it('refuses every raw-content shape on v1, which no v1 pin shows', async () => {
    const { model } = await buildUploadsModel('sdk-v1', (config) =>
      selectRawContent(config, false),
    );

    expect(goWriter.inspect(model).shapes.map(({ description }) => description)).toEqual([
      'method files.download: its response',
      'method files.put_note: a named whole body',
      'method files.put_note: body parameter body',
      'method files.put_raw: a named whole body',
      'method files.put_raw: body parameter body',
      'method files.summary: its response',
    ]);
  });

  it('refuses the indices query array format on v2, whose runtime encoder panics, and not on v1', async () => {
    const withIndices = (config: string, isV2: boolean): string =>
      selectRawContent(config, isV2).replace(
        'resources:',
        'query_settings:\n  array_format: indices\nresources:',
      );
    const v2 = await buildUploadsModel('indices-v2', (config) => withIndices(config, true));
    const v1 = await buildUploadsModel('indices-v1', (config) => withIndices(config, false));
    const indicesShape = {
      description: 'the indices query array format on v2, whose runtime encoder panics',
      configKeyPath: 'query_settings.array_format',
    };

    expect(goWriter.inspect(v2.model).shapes).toEqual([expect.objectContaining(indicesShape)]);
    expect(goWriter.inspect(v1.model).shapes).not.toContainEqual(
      expect.objectContaining(indicesShape),
    );
  });
});
