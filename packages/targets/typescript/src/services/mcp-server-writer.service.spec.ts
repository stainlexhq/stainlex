import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { type IMcpServerModel, type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import type { ISdkJson, ITargetWriterContext } from '@stainlex/writer-kit';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { mcpServerDependencies } from '../constants/mcp-server-dependencies.constant.js';
import { mcpServerTemplates } from '../constants/mcp-server-templates.constant.js';
import { MissingSdkJsonException } from '../exceptions/missing-sdk-json.exception.js';
import type { IMcpServerFileBuilder } from '../interfaces/i-mcp-server-file-builder.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { createMcpServerWriterService } from '../typescript-mcp.module.js';
import { FileHeaderService } from './file-header.service.js';
import { McpRuntimeFilesService } from './mcp-runtime-files.service.js';
import { McpServerWriterService } from './mcp-server-writer.service.js';
import { PrettierFormatter } from './prettier.formatter.js';
import { TypeScriptNamingService } from './typescript-naming.service.js';

const writerParts = {
  fileHeaderService: new FileHeaderService(),
  formatter: new PrettierFormatter(),
  typeScriptNamingService: new TypeScriptNamingService(new ModelNamingService()),
};
const writerService = createMcpServerWriterService(writerParts);

const emptySdkJson: ISdkJson = {
  name: 'acme',
  kind: 'spec',
  security_schemes: [],
  resources: {},
  diagnostics: {},
  metadata: {},
  readme: {},
  decls: {},
  snippets: {},
  snippetResponses: {},
  docs: { languages: [] },
};

const context: ITargetWriterContext = {
  generatorVersion: '0.0.0-test',
  sdkJson: emptySdkJson,
  dependencyReleases: new Map(),
};

let plainModel: ISdkModel;
let mcpModel: ISdkModel;

/** Gives the model's MCP server, failing the test when it has none. */
function requireMcpServer(model: ISdkModel): IMcpServerModel {
  const mcpServer = model.typescriptTarget?.mcpServer ?? null;
  if (mcpServer === null) {
    throw new Error('the model has no MCP server');
  }
  return mcpServer;
}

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
      mcpServer: {
        packageName: '@acme/$&-mcp',
        isCodeToolEnabled: true,
        isDocsToolEnabled: true,
        isCloudflareWorkerGenerated: false,
        instructions: null,
        oauthResourceMetadata: null,
        oauthAuthorizationFlow: null,
        codePermissions: {
          isHttpGetAllowed: null,
          allowedMethodPatterns: null,
          blockedMethodPatterns: [],
        },
        docker: null,
      },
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
      'packages/mcp-server/build',
      'packages/mcp-server/scripts/copy-bundle-files.cjs',
      'packages/mcp-server/scripts/postprocess-dist-package-json.cjs',
      'packages/mcp-server/src/index.ts',
      'packages/mcp-server/src/server.ts',
      'packages/mcp-server/src/stdio.ts',
      'packages/mcp-server/src/docs-index.json',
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

  it('states the package name and version as written, and leaves no placeholder', async () => {
    const sources = (await writerService.write(mcpModel, context))
      .filter(({ path }) => path.endsWith('.ts'))
      .map(({ content }) => content)
      .join('');

    expect(sources).toContain("'@acme/$&-mcp'");
    expect(sources).toContain("'0.1.0-alpha.1'");
    expect(sources).not.toMatch(/stainlex-mcp-server|0\.0\.0-stainlex/u);
  });

  it('declares the bin, the build and the link to the SDK', async () => {
    const manifest: unknown = JSON.parse(await readWritten('packages/mcp-server/package.json'));

    expect(manifest).toMatchObject({
      name: '@acme/$&-mcp',
      bin: { 'mcp-server': 'dist/index.js' },
      files: ['dist'],
      scripts: { build: 'bash ./build' },
      dependencies: { acme: 'link:../../dist/' },
    });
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
      [...imported, 'typescript', 'acme'].sort(),
    );
    expect(manifest.dependencies['@modelcontextprotocol/sdk']).toBe(
      mcpServerDependencies.server['@modelcontextprotocol/sdk'],
    );
    expect(manifest.dependencies).not.toHaveProperty('express');
  });

  it('pins deno 2.9.8 as an optional dependency', async () => {
    const manifest: unknown = JSON.parse(await readWritten('packages/mcp-server/package.json'));

    expect(manifest).toMatchObject({ optionalDependencies: { deno: '2.9.8' } });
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
      const request = {
        mcpServer: requireMcpServer(mcpModel),
        model: mcpModel,
        sdkJson: emptySdkJson,
      };
      const server = new McpRuntimeFilesService(mcpServerTemplates, runtimeDirectory);
      const worker = new McpRuntimeFilesService(
        {
          templateFolder: 'mcp-server/cloudflare-worker',
          outputDirectory: 'packages/mcp-server/cloudflare-worker',
          excludedFolders: [],
        },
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
