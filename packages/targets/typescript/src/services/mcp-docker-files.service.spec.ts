import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  type IMcpDockerPublishingModel,
  type ISdkModel,
  PackageManager,
} from '@stainlex/sdk-model';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { buildMcpFileRequest, defaultMcpServer } from '../test-support/mcp-server.spec-support.js';
import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { mcpDenoVersions } from '../constants/mcp-deno-version.constant.js';
import { McpDockerFilesService } from './mcp-docker-files.service.js';

/** How one run of `bin/docker-tags` differs from the usual one. */
interface IDockerTagsRun {
  /** Its arguments. */
  words?: readonly string[];
  /** The login in its environment. */
  login?: Readonly<Record<string, string>>;
  /** The image the config names. */
  imageName?: string;
}

/** How a run ended. */
interface IDockerTagsOutcome {
  status: number;
  stdout: string;
  stderr: string;
}

const service = new McpDockerFilesService();
const dockerfilePath = 'packages/mcp-server/Dockerfile';
const workflowPath = '.github/workflows/docker-mcp.yml';
const acmeImage: IMcpDockerPublishingModel = {
  imageName: 'acme/mcp',
  registry: 'docker.io',
  releaseEnvironment: null,
};

let model: ISdkModel;

/** Writes the Docker files, by path. */
async function buildFiles(
  docker: IMcpDockerPublishingModel | null,
  { isCodeToolEnabled = true, packageManager = PackageManager.pnpm } = {},
): Promise<ReadonlyMap<string, string>> {
  const request = buildMcpFileRequest({ ...model, client: { ...model.client, packageManager } });
  const files = await service.buildFiles({
    ...request,
    mcpServer: { ...defaultMcpServer, docker, isCodeToolEnabled },
  });
  return new Map(files.map(({ path, content }) => [path, content]));
}

/** Reads one of the Docker files. */
async function readFile(
  path: string,
  docker: IMcpDockerPublishingModel = acmeImage,
  options: Parameters<typeof buildFiles>[1] = {},
): Promise<string> {
  return (await buildFiles(docker, options)).get(path) ?? '';
}

beforeAll(async () => {
  model = await buildAcmeFixtureModel();
});

describe('McpDockerFilesService (F31, F39, M9 task 758)', () => {
  it('writes no docker file without publish.docker', async () => {
    expect((await buildFiles(null)).size).toBe(0);
    expect((await buildFiles({ ...acmeImage, imageName: null })).size).toBe(0);
    expect([...(await buildFiles(acmeImage)).keys()]).toEqual([
      dockerfilePath,
      '.dockerignore',
      'bin/docker-tags',
      workflowPath,
    ]);
  });

  it('uses the configured registry', async () => {
    const docker = {
      imageName: 'acme/mcp',
      registry: 'ghcr.io',
      releaseEnvironment: 'release: eu #1',
    };

    expect(parse(await readFile(workflowPath, docker))).toMatchObject({
      on: { workflow_dispatch: null, release: { types: ['published'] } },
      jobs: {
        docker: {
          environment: 'release: eu #1',
          permissions: { contents: 'read' },
          steps: expect.arrayContaining([
            expect.objectContaining({
              name: 'Log in to the registry',
              with: {
                registry: 'ghcr.io',
                username: `\${{ vars.DOCKERHUB_USERNAME }}`,
                password: `\${{ secrets.DOCKERHUB_TOKEN }}`,
              },
            }),
            expect.objectContaining({
              name: 'Build and push the image',
              with: {
                context: '.',
                file: dockerfilePath,
                platforms: 'linux/amd64,linux/arm64',
                push: true,
                provenance: 'mode=max',
                sbom: true,
                tags: `\${{ steps.tags.outputs.tags }}`,
              },
            }),
          ]) as object[],
        },
      },
    });
    expect(await readFile('bin/docker-tags', docker)).toContain('const registry = "ghcr.io";');
    expect(await readFile(workflowPath)).not.toContain('environment:');
  });

  it('pins every action by its commit, and gives the token to two steps alone', async () => {
    const workflow = await readFile(workflowPath);
    const uses = workflow.match(/uses: .*/gu) ?? [];

    expect(uses.length).toBe(5);
    expect(uses.filter((line) => !/^uses: [\w./-]+@[0-9a-f]{40} # v\d/u.test(line))).toEqual([]);
    expect(workflow.match(/secrets\.\w+/gu)).toEqual([
      'secrets.DOCKERHUB_TOKEN',
      'secrets.DOCKERHUB_TOKEN',
    ]);
  });

  it('puts no text of the config in the Dockerfile, .dockerignore or a shell command', async () => {
    const hostile = {
      imageName: '$(touch owned)',
      registry: '`id`"; rm -rf /',
      releaseEnvironment: "'\n    env: { X: $(id) }",
    };
    const files = await buildFiles(hostile);
    const workflow = parse(files.get(workflowPath) ?? '') as {
      jobs: { docker: { environment: string; steps: Array<{ run?: string }> } };
    };

    expect(files.get(dockerfilePath)).toBe(await readFile(dockerfilePath));
    expect(files.get('.dockerignore')).toBe(await readFile('.dockerignore'));
    expect(workflow.jobs.docker.environment).toBe(hostile.releaseEnvironment);
    const commands = workflow.jobs.docker.steps.map(({ run }) => run ?? '').join('\n');
    expect(commands).not.toMatch(/owned|rm -rf|`id`/u);
    expect(commands).not.toContain(`\${{`);
  });

  it("runs as a user without rights, with Deno at the server's own version, and lets a container be reached (R74)", async () => {
    const dockerfile = await readFile(dockerfilePath);
    const [, runtime = ''] = dockerfile.split(/^FROM node:24-alpine@\S+ AS node$/mu);

    expect(runtime).toContain('FROM denoland/deno:alpine-2.9.9@sha256:');
    expect(runtime).toMatch(/^USER 1000:1000$/mu);
    expect(runtime).toMatch(/^ENV .*MCP_SERVER_HOST=0\.0\.0\.0/mu);
    expect(runtime).toContain('ENTRYPOINT ["/tini", "--", "node", "/server/dist/index.js"]');
    expect(runtime).not.toMatch(/^RUN |COPY \. /mu);
    expect(dockerfile).toContain('npm install --global pnpm');
  });

  it("pins each base image by its digest, Deno's at the version the server pins", async () => {
    const files = await Promise.all(
      [true, false].map((isCodeToolEnabled) =>
        readFile(dockerfilePath, acmeImage, { isCodeToolEnabled }),
      ),
    );
    const images = files.flatMap((text) => text.match(/^FROM .*$/gmu) ?? []);

    expect(images).toHaveLength(6);
    expect(
      images.filter((line) => !/:[\w.-]+@sha256:[0-9a-f]{64}(?: AS \w+)?$/u.test(line)),
    ).toEqual([]);
    expect(files[0]).toContain(`FROM denoland/deno:alpine-${mcpDenoVersions.installed}@sha256:`);
  });

  it('keeps every release waiting for its turn', async () => {
    expect(parse(await readFile(workflowPath))).toMatchObject({
      concurrency: { group: 'docker-mcp', 'cancel-in-progress': false, queue: 'max' },
    });
  });

  it('leaves Deno out of a server that runs no code, and pnpm out of an npm or Yarn build', async () => {
    const dockerfile = await readFile(dockerfilePath, acmeImage, {
      isCodeToolEnabled: false,
      packageManager: PackageManager.npm,
    });

    expect(dockerfile).not.toMatch(/deno|pnpm/iu);
    expect(dockerfile).toMatch(/^USER 65534:65534$/mu);
  });

  it('sends only what the build reads, and never a secret', async () => {
    const lines = (await readFile('.dockerignore')).split('\n');

    expect(lines.find((line) => line !== '' && !line.startsWith('#'))).toBe('*');
    for (const path of ['**/.env*', '**/.git', '**/node_modules', '**/.npmrc']) {
      expect(lines.indexOf(path)).toBeGreaterThan(lines.lastIndexOf('!packages'));
    }
  });
});

describe('bin/docker-tags', () => {
  const directories: string[] = [];
  const servers: Server[] = [];

  afterEach(() => {
    servers.splice(0).forEach((server) => server.close());
  });

  afterAll(() => {
    directories.forEach((directory) => {
      rmSync(directory, { recursive: true, force: true });
    });
  });

  /**
   * Starts a registry that gives an image's tags two at a time, and only to whoever has the token its login gives.
   *
   * @param tags - the image's tags, or `null` when there is no such image yet.
   * @param login - what the login must be sent, or `undefined` for anyone.
   */
  async function startRegistry(tags: readonly string[] | null, login?: string): Promise<string> {
    const listTags = ({ searchParams }: URL, response: ServerResponse): void => {
      if (tags === null) {
        response.writeHead(404).end('{"errors":[{"code":"NAME_UNKNOWN"}]}');
        return;
      }
      const start = Number(searchParams.get('last') ?? '0');
      const next = `</v2/acme/mcp/tags/list?last=${String(start + 2)}>; rel="next"`;
      response
        .writeHead(200, start + 2 < tags.length ? { link: next } : {})
        .end(JSON.stringify({ name: 'acme/mcp', tags: tags.slice(start, start + 2) }));
    };
    const giveToken = ({ searchParams }: URL, response: ServerResponse, sent?: string): void => {
      const scope = `repository:acme/mcp:${login === undefined ? 'pull' : 'pull,push'}`;
      response
        .writeHead(sent === login && searchParams.get('scope') === scope ? 200 : 403)
        .end(JSON.stringify({ token: 'registry-token' }));
    };
    const server = createServer(({ headers, url }, response) => {
      const address = new URL(url ?? '/', `http://${headers.host ?? ''}`);
      if (address.pathname === '/token') {
        giveToken(address, response, headers.authorization);
      } else if (headers.authorization === 'Bearer registry-token') {
        listTags(address, response);
      } else {
        const challenge = `Bearer realm="${address.origin}/token",service="${address.host}"`;
        response.writeHead(401, { 'www-authenticate': challenge }).end();
      }
    });
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    return `127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  }

  /** Runs the script for a version of an image in a registry; the version is the one in `package.json`. */
  async function run(
    registry: string,
    version: string,
    { words = [], login = {}, imageName = 'acme/mcp' }: IDockerTagsRun = {},
  ): Promise<IDockerTagsOutcome> {
    const directory = mkdtempSync(join(tmpdir(), 'stainlex-docker-tags-'));
    directories.push(directory);
    mkdirSync(join(directory, 'bin'));
    const script = await readFile('bin/docker-tags', { ...acmeImage, registry, imageName });
    writeFileSync(join(directory, 'bin/docker-tags'), script);
    writeFileSync(join(directory, 'package.json'), JSON.stringify({ name: 'acme', version }));
    // The login is set from outside, over whatever this machine has.
    const variables = { DOCKERHUB_USERNAME: '', DOCKERHUB_TOKEN: '', ...login };
    writeFileSync(
      join(directory, 'login.cjs'),
      `Object.assign(process.env, ${JSON.stringify(variables)});`,
    );
    return new Promise((resolve) => {
      const child = spawn(
        process.execPath,
        ['--require', './login.cjs', 'bin/docker-tags', ...words],
        { cwd: directory },
      );
      const outcome = { status: -1, stdout: '', stderr: '' };
      child.stdout.on('data', (chunk) => (outcome.stdout += String(chunk)));
      child.stderr.on('data', (chunk) => (outcome.stderr += String(chunk)));
      child.on('close', (code) => {
        resolve({ ...outcome, status: code ?? -1 });
      });
    });
  }

  it.each([
    ['the first version', '1.2.3', null, ['1.2.3', '1.2', '1', 'latest']],
    ['a newer version', '1.3.0', ['1.2.3', '1.2', '1', 'latest'], ['1.3.0', '1.3', '1', 'latest']],
    ['a second run', '1.2.3', ['1.2.3', '1.2'], ['1.2.3', '1.2', '1', 'latest']],
    ['a patch of an older major', '1.2.4', ['1.2.3', '2.0.0'], ['1.2.4', '1.2', '1']],
    ['a patch of an older minor', '1.2.4', ['1.2.3', '1.10.0', '1.3.0'], ['1.2.4', '1.2']],
    ['an older patch', '1.2.2', ['1.2.3'], ['1.2.2']],
    [
      'a stable version after a prerelease of a later one',
      '1.2.3',
      ['2.0.0-beta.1'],
      ['1.2.3', '1.2', '1', 'latest'],
    ],
    ['a patch below a version pushed by hand', '1.2.3', ['v2.0.0'], ['1.2.3', '1.2', '1']],
    ['a prerelease', '2.0.0-beta.2', ['1.2.3', '2.0.0-beta.1', 'beta'], ['2.0.0-beta.2', 'beta']],
    ['an older prerelease', '2.0.0-beta.2', ['2.0.0-beta.10'], ['2.0.0-beta.2']],
    ['the first prerelease of all', '0.1.0-alpha.1', null, ['0.1.0-alpha.1', 'alpha']],
    ['a prerelease without a word', '1.0.0-1', [], ['1.0.0-1']],
    ['a prerelease named latest', '1.0.0-latest.1', [], ['1.0.0-latest.1']],
  ])('gives %s its tags', async (_case, version, published, expected) => {
    const registry = await startRegistry(published);
    const { status, stdout, stderr } = await run(registry, version);

    expect(stderr).toBe('');
    expect(status).toBe(0);
    expect(stdout.trim().split('\n')).toEqual(expected.map((tag) => `${registry}/acme/mcp:${tag}`));
  });

  it('says whether the version has an image, and takes a version by hand', async () => {
    const registry = await startRegistry(['1.2.3']);
    const ask = async (version: string): Promise<string> =>
      (await run(registry, '9.9.9', { words: ['--published', version] })).stdout.trim();

    expect(await ask('1.2.3')).toBe('true');
    expect(await ask('1.2.4')).toBe('false');
    expect((await run(registry, '9.9.9', { words: ['1.2.4'] })).stdout).toContain(':1.2.4\n');
  });

  it('logs in when it has a login, and never shows it', async () => {
    const login = `Basic ${Buffer.from('robot:s3cret').toString('base64')}`;
    const registry = await startRegistry(['1.0.0'], login);
    const allowed = await run(registry, '1.0.1', {
      login: { DOCKERHUB_USERNAME: 'robot', DOCKERHUB_TOKEN: 's3cret' },
    });
    const refused = await run(registry, '1.0.1', {
      login: { DOCKERHUB_USERNAME: 'robot', DOCKERHUB_TOKEN: 'wr0ng' },
    });

    expect(allowed.stdout).toContain(':latest');
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain('refused the login (403)');
    expect(`${allowed.stdout}${refused.stdout}${refused.stderr}`).not.toMatch(
      /s3cret|wr0ng|Basic/u,
    );
  });

  /** Starts a registry that gives every request the same answer. */
  async function startOddRegistry(
    status: number,
    body: string,
    headers: Readonly<Record<string, string>> = {},
  ): Promise<string> {
    const server = createServer(({ url }, response) => {
      const isNextPage = url?.includes('last=') === true;
      const lastPage = '{"tags":["2.0.0"]}';
      response.writeHead(status, isNextPage ? {} : headers).end(isNextPage ? lastPage : body);
    });
    servers.push(server);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    return `127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  }

  it.each([
    ['a page that is not found', 404, '<html>Not found</html>'],
    ['a route that is not found', 404, '{"errors":[{"code":"NOT_FOUND"}]}'],
    ['an empty answer', 200, '{}'],
    ['errors with a good status', 200, '{"errors":[{"code":"UNKNOWN"}]}'],
    ['a page with a good status', 200, '<html>Welcome</html>'],
  ])('fails rather than move latest back on %s', async (_case, status, body) => {
    const outcome = await run(await startOddRegistry(status, body), '1.2.3');

    expect(outcome.stdout).toBe('');
    expect(outcome.stderr).toMatch(/^ERROR: /u);
    expect(outcome.status).toBe(1);
  });

  it('reads an image without tags, and a next page however its link is written', async () => {
    const empty = await run(await startOddRegistry(200, '{"tags":null}'), '1.2.3');
    const link = '</v2/acme/mcp/tags/list?last=1>; title="more"; REL=next';
    const paged = await run(await startOddRegistry(200, '{"tags":["1.0.0"]}', { link }), '1.2.3');

    expect(empty.stdout).toContain(':latest\n');
    expect(paged.stdout).toContain(':1.2.3\n');
    expect(paged.stdout).not.toContain(':latest');
  });

  it('fails rather than guess when the registry does not answer', async () => {
    const { status, stdout, stderr } = await run('127.0.0.1:1', '1.2.3');

    expect(status).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^ERROR: /u);
  });

  it.each([
    ['a version', '1.2.3\nx', 'acme/mcp', 'is not a version'],
    ['an image', '1.2.3', 'acme/mcp:x\nevil', 'is not the name of a Docker image'],
  ])('refuses text that is not %s', async (_case, version, imageName, message) => {
    const { status, stdout, stderr } = await run('127.0.0.1:1', version, { imageName });

    expect(status).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toContain(message);
  });
});
