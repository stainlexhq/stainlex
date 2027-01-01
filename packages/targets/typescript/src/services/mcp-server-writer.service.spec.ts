import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type ISdkModel, ModelNamingService, PackageManager } from '@stainlex/sdk-model';
import type { ITargetWriterContext } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { mcpServerDependencies } from '../constants/mcp-server-dependencies.constant.js';
import { mcpServerTemplates } from '../constants/mcp-server-templates.constant.js';
import { MissingSdkJsonException } from '../exceptions/missing-sdk-json.exception.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import {
  buildMcpFileRequest,
  defaultMcpServer,
  emptySdkJson,
} from '../test-support/mcp-server.spec-support.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { createMcpServerWriterService } from '../typescript-mcp.module.js';
import { FileHeaderService } from './file-header.service.js';
import { McpExposureWarningService } from './mcp-exposure-warning.service.js';
import { McpNamingService } from './mcp-naming.service.js';
import { McpRuntimeFilesService } from './mcp-runtime-files.service.js';
import { McpServerWriterService } from './mcp-server-writer.service.js';
import { PrettierFormatter } from './prettier.formatter.js';
import { ResourceLayoutService } from './resource-layout.service.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

const typeScriptNamingService = new TypeScriptNamingService(new ModelNamingService());
const writerParts = {
  fileHeaderService: new FileHeaderService(),
  formatter: new PrettierFormatter(),
  resourceLayoutService: new ResourceLayoutService(typeScriptNamingService),
  typeScriptNamingService,
};
const writerService = createMcpServerWriterService(writerParts);
const mcpNamingService = new McpNamingService();

const context: ITargetWriterContext = {
  generatorVersion: '0.0.0-test',
  sdkJson: emptySdkJson,
  dependencyReleases: new Map(),
};

let plainModel: ISdkModel;
let mcpModel: ISdkModel;

/** Reads one written file, failing the test when it is missing. */
async function readWritten(path: string): Promise<string> {
  const file = (await writerService.write(mcpModel, context)).find((entry) => entry.path === path);
  if (file === undefined) {
    throw new Error(`${path} was not written`);
  }
  return file.content;
}

beforeAll(async () => {
  plainModel = await buildAcmeFixtureModel();
  mcpModel = {
    ...plainModel,
    client: { ...plainModel.client, fileHeader: 'Acme header' },
    typescriptTarget: {
      target: 'typescript',
      packageName: 'acme',
      mcpServer: { ...defaultMcpServer, packageName: '@acme/$&-mcp' },
    },
  };
});

describe('McpServerWriterService', () => {
  it('writes nothing without mcp_server, SDKJSON or not', async () => {
    expect(await writerService.write(plainModel, context)).toEqual([]);
    expect(await writerService.write(plainModel, { ...context, sdkJson: null })).toEqual([]);
  });

  it('writes every file under packages/mcp-server, in one order', async () => {
    const paths = (await writerService.write(mcpModel, context)).map(({ path }) => path);

    expect(paths).toEqual([
      'packages/mcp-server/package.json',
      'packages/mcp-server/tsconfig.json',
      'packages/mcp-server/manifest.json',
      'packages/mcp-server/README.md',
      'packages/mcp-server/build',
      'packages/mcp-server/scripts/install-package',
      'packages/mcp-server/scripts/lock-installed.cjs',
      'packages/mcp-server/scripts/pack-bundle',
      'packages/mcp-server/scripts/stage-package.cjs',
      'packages/mcp-server/src/api-client.ts',
      'packages/mcp-server/src/caller-permissions.ts',
      'packages/mcp-server/src/caller.ts',
      'packages/mcp-server/src/code-environment.ts',
      'packages/mcp-server/src/code-gate.ts',
      'packages/mcp-server/src/code-limits.ts',
      'packages/mcp-server/src/code-run-places.ts',
      'packages/mcp-server/src/code-tool-runner.ts',
      'packages/mcp-server/src/code-tool-types.ts',
      'packages/mcp-server/src/code-tool.ts',
      'packages/mcp-server/src/code-worker.cts',
      'packages/mcp-server/src/deno-path.ts',
      'packages/mcp-server/src/docs-folder.ts',
      'packages/mcp-server/src/docs-markdown.ts',
      'packages/mcp-server/src/docs-search-index.ts',
      'packages/mcp-server/src/docs-search-tool.ts',
      'packages/mcp-server/src/docs-search.ts',
      'packages/mcp-server/src/endpoint-arguments.ts',
      'packages/mcp-server/src/endpoint-limits.ts',
      'packages/mcp-server/src/endpoint-request-guard.ts',
      'packages/mcp-server/src/endpoint-tool-result.ts',
      'packages/mcp-server/src/endpoint-tools-file.ts',
      'packages/mcp-server/src/endpoint-tools-handler.ts',
      'packages/mcp-server/src/endpoint-tools.ts',
      'packages/mcp-server/src/gate-answers.ts',
      'packages/mcp-server/src/gate-bodies.ts',
      'packages/mcp-server/src/gate-fetch.ts',
      'packages/mcp-server/src/http-guard.ts',
      'packages/mcp-server/src/http-limits.ts',
      'packages/mcp-server/src/http-listener.ts',
      'packages/mcp-server/src/http-message.ts',
      'packages/mcp-server/src/http-refusal.ts',
      'packages/mcp-server/src/http.ts',
      'packages/mcp-server/src/index.ts',
      'packages/mcp-server/src/instructions.ts',
      'packages/mcp-server/src/log-redaction.ts',
      'packages/mcp-server/src/logger.ts',
      'packages/mcp-server/src/mcp-tool.ts',
      'packages/mcp-server/src/memory-watch.ts',
      'packages/mcp-server/src/methods-resolver.ts',
      'packages/mcp-server/src/oauth-resource.ts',
      'packages/mcp-server/src/options.ts',
      'packages/mcp-server/src/request-rules.ts',
      'packages/mcp-server/src/request-templates.ts',
      'packages/mcp-server/src/running-calls.ts',
      'packages/mcp-server/src/secret-mask.ts',
      'packages/mcp-server/src/server.ts',
      'packages/mcp-server/src/stdio.ts',
      'packages/mcp-server/src/token-watch.ts',
      'packages/mcp-server/src/tool-selection.ts',
      'packages/mcp-server/src/tool-server.ts',
      'packages/mcp-server/src/code-settings.ts',
      'packages/mcp-server/src/server-settings.ts',
      'packages/mcp-server/src/methods.ts',
      'packages/mcp-server/src/docs-index.json',
      'packages/mcp-server/src/endpoint-tools.json',
    ]);
  });

  it('keeps the shebang first, above the configured and the generated-file header', async () => {
    const [first, ...rest] = (await readWritten('packages/mcp-server/src/index.ts')).split('\n');

    expect(first).toBe('#!/usr/bin/env node');
    expect(rest.slice(0, 4)).toEqual([
      '',
      '// Acme header',
      '',
      '// File generated from our OpenAPI spec by stainlex 0.0.0-test.',
    ]);
  });

  it('states the server name, and leaves no placeholder', async () => {
    const sources = (await writerService.write(mcpModel, context))
      .filter(({ path }) => path.endsWith('.ts'))
      .map(({ content }) => content)
      .join('');

    expect(sources).toContain("'acme_api'");
    expect(sources).not.toContain('stainlex-mcp-server');
  });

  it('declares the bin, the shipped files and the one dependency list', async () => {
    const manifest: unknown = JSON.parse(await readWritten('packages/mcp-server/package.json'));

    expect(manifest).toMatchObject({
      name: '@acme/$&-mcp',
      bin: { 'mcp-server': 'dist/index.js' },
      // The docs search reads its index and READMEs from `src/` at run time.
      files: ['dist', 'src/docs-index.json', 'src/endpoint-tools.json', 'src/readmes'],
      dependencies: { acme: 'link:../..' },
      optionalDependencies: { deno: '2.9.9' },
      // Its SDK is a link, so it is `publish/` that is published.
      private: true,
      scripts: { build: 'bash ./build' },
      devDependencies: mcpServerDependencies.serverDevelopment,
    });
  });

  it.each([
    [PackageManager.pnpm, 'link:../..'],
    [PackageManager.yarn, 'link:../..'],
    [PackageManager.npm, 'file:../..'],
  ])('links the SDK as %s does', async (packageManager, specifier) => {
    const files = await writerService.write(
      { ...mcpModel, client: { ...mcpModel.client, packageManager } },
      context,
    );

    expect(files.find(({ path }) => path.endsWith('/package.json'))?.content).toContain(
      `"acme": "${specifier}"`,
    );
  });

  it('lists only dependencies the server imports', async () => {
    const files = await writerService.write(mcpModel, context);
    const manifest = JSON.parse(await readWritten('packages/mcp-server/package.json')) as {
      dependencies: Record<string, string>;
    };
    const sources = files
      .filter(({ path }) => path.endsWith('.ts'))
      .map(({ content }) => content)
      .join('');
    const declared = Object.keys(mcpServerDependencies.server);
    const imported = declared.filter((name) => sources.includes(`'${name}`));

    expect(Object.keys(manifest.dependencies).sort()).toEqual(
      [...new Set([...imported, 'typescript', 'acme'])].sort(),
    );
    expect(manifest.dependencies['@modelcontextprotocol/sdk']).toBe(
      mcpServerDependencies.server['@modelcontextprotocol/sdk'],
    );
    expect(manifest.dependencies).not.toHaveProperty('express');
  });

  it('brings Deno along only for a server that runs code', async () => {
    const docsOnly = { ...defaultMcpServer, isCodeToolEnabled: false };
    const files = await writerService.write(
      {
        ...mcpModel,
        typescriptTarget: { target: 'typescript', packageName: 'acme', mcpServer: docsOnly },
      },
      context,
    );

    expect(files.find(({ path }) => path.endsWith('/package.json'))?.content).not.toContain('deno');
  });

  it('writes a builder file at the SDK root, and formats .cts as it does .ts', async () => {
    const script = { path: 'bin/docker-tags', content: '#!/bin/sh\n', isExecutable: true };
    const paths = {
      path: 'packages/mcp-server/src/paths.cts',
      content: 'export const a = "b"',
      isExecutable: true,
    };
    const rootBuilder: IMcpServerFileBuilder = {
      buildFiles: vi.fn().mockResolvedValue([script, paths]),
    };
    const rootWriterService = new McpServerWriterService(
      [rootBuilder],
      writerParts.fileHeaderService,
      writerParts.formatter,
      [new McpExposureWarningService(writerParts.resourceLayoutService)],
    );
    const [writtenScript, writtenPaths] = await rootWriterService.write(mcpModel, context);

    expect(writtenScript).toEqual(script);
    expect(writtenPaths).toMatchObject({ path: paths.path, isExecutable: true });
    expect(writtenPaths?.content).toMatch(/^\/\/ Acme header\n[^]*export const a = 'b';\n$/u);
  });

  it('ships only the templates of its own folder, never those of an excluded one', async () => {
    const runtimeDirectory = mkdtempSync(join(tmpdir(), 'stainlex-mcp-templates-'));
    try {
      mkdirSync(join(runtimeDirectory, 'mcp-server/cloudflare-worker/src'), { recursive: true });
      writeFileSync(join(runtimeDirectory, 'mcp-server/a.txt'), 'server');
      writeFileSync(join(runtimeDirectory, 'mcp-server/cloudflare-worker/src/b.txt'), 'worker');
      const request = buildMcpFileRequest(mcpModel);
      const server = new McpRuntimeFilesService(
        mcpServerTemplates,
        mcpNamingService,
        runtimeDirectory,
      );
      const worker = new McpRuntimeFilesService(
        {
          templateFolder: 'mcp-server/cloudflare-worker',
          outputDirectory: 'packages/mcp-server/cloudflare-worker',
          excludedFolders: [],
        },
        mcpNamingService,
        runtimeDirectory,
      );

      expect(await server.buildFiles(request)).toEqual([
        { path: 'packages/mcp-server/a.txt', content: 'server' },
      ]);
      expect(await worker.buildFiles(request)).toEqual([
        { path: 'packages/mcp-server/cloudflare-worker/src/b.txt', content: 'worker' },
      ]);
    } finally {
      rmSync(runtimeDirectory, { recursive: true, force: true });
    }
  });

  it('refuses to write a server without SDKJSON', async () => {
    await expect(writerService.write(mcpModel, { ...context, sdkJson: null })).rejects.toThrow(
      MissingSdkJsonException,
    );
  });
});
