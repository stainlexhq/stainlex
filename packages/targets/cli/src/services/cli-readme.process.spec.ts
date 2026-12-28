import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { GoSurface } from '@stainlex/target-go/naming';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { goColdBuildTimeoutMs } from '../../../../../test/support/go-build-limit.mjs';
import { buildCliReadme } from '../../test/cli-readme.js';
import { buildCommandsModel } from '../../test/commands-cli.js';
import { cloneUnpublishedCli, type IUnpublishedCli } from '../../test/unpublished-cli.js';
import { createCliModule } from '../cli.module.js';

const { languageProfile } = createCliModule(new ModelNamingService()).cliWriter;

/** What a repository's module files hold. */
interface IModuleFiles {
  /** The text of `go.mod`. */
  goMod: string;
  /** The text of `go.sum`. */
  goSum: string;
}

/**
 * The README is followed as a user reads it: every command below is taken from its text. The cases follow
 * one repository through its life, so they run in order.
 */
describe('the commands of the README, run in a clone (M10 tasks 810 and 811)', () => {
  let model: ISdkModel;
  let clone: IUnpublishedCli | undefined;
  let written: IModuleFiles;
  let server: Server;
  let origin: string;
  const bodies: string[] = [];

  /** The clone. */
  function requireClone(): IUnpublishedCli {
    if (clone === undefined) {
      throw new Error('the CLI was not written');
    }
    return clone;
  }

  /** Its module files. */
  const readModuleFiles = (): IModuleFiles => ({
    goMod: readFileSync(join(requireClone().directory, 'go.mod'), 'utf8'),
    goSum: readFileSync(join(requireClone().directory, 'go.sum'), 'utf8'),
  });

  /** The lines of each shell block under one heading of the README. */
  function listShellBlocks(heading: string): string[][] {
    const [, section = ''] = buildCliReadme(languageProfile, model).split(`\n${heading}\n`);
    const [text = ''] = section.split(/\n#+ /u);
    const blocks = [...text.matchAll(/```sh\n([\s\S]*?)\n```/gu)].map(([, lines = '']) =>
      lines.split('\n'),
    );
    if (blocks.length === 0) {
      throw new Error(`the README has no command under ${heading}`);
    }
    return blocks;
  }

  /** Runs lines one after the other, each of which must succeed, and returns what the last one prints. */
  async function runAll(lines: readonly string[]): Promise<string> {
    let printed = '';
    for (const line of lines) {
      const { exitCode, stderr, stdout } = await requireClone().run(line);
      expect(exitCode, `${line}: ${stderr}`).toBe(0);
      printed = stdout;
    }
    return printed;
  }

  /** Runs a script that must fail for want of the Go SDK, and change nothing. */
  async function expectMissingSdk(line: string): Promise<void> {
    const before = readModuleFiles();
    const { exitCode, stderr } = await requireClone().run(line);

    expect(exitCode).toBe(1);
    expect(stderr).toContain('./scripts/link <path to the Go SDK>');
    expect(stderr).toContain('publish it first');
    expect(readModuleFiles()).toEqual(before);
  }

  beforeAll(async () => {
    server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        bodies.push(Buffer.concat(chunks).toString('utf8'));
        response.setHeader('content-type', 'application/json');
        response.end('{"id":"o1"}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
    model = await buildCommandsModel(GoSurface.v2);
    clone = await cloneUnpublishedCli(model);
    written = readModuleFiles();
  }, goColdBuildTimeoutMs);

  afterAll(async () => {
    clone?.remove();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it(
    'fails bootstrap and changes nothing while the Go SDK is not published',
    async () => {
      await expectMissingSdk('./scripts/bootstrap');
      expect(readModuleFiles()).toEqual(written);
    },
    goColdBuildTimeoutMs,
  );

  it(
    'runs the CLI with a local copy of the Go SDK, which unlink then keeps',
    async () => {
      const [, linkBlock = []] = listShellBlocks('### Running locally');

      expect(await runAll(linkBlock)).toContain('acme');
      expect(readModuleFiles().goMod).toContain('=> ../go-sdk');
      await expectMissingSdk('./scripts/unlink');

      const missing = await requireClone().run('./scripts/link ../no-such-folder');
      expect(missing.exitCode).toBe(1);
      expect(readModuleFiles().goMod).toContain('=> ../go-sdk');
    },
    goColdBuildTimeoutMs,
  );

  it(
    'runs the CLI after bootstrap once the Go SDK is published, and leaves no file to commit but go.sum',
    async () => {
      await requireClone().publishSdk();
      await runAll(['./scripts/unlink']);
      expect(readModuleFiles().goMod).toBe(written.goMod);

      writeFileSync(join(requireClone().directory, 'go.sum'), written.goSum);
      const [bootstrapBlock = []] = listShellBlocks('### Running locally');
      expect(await runAll(bootstrapBlock)).toContain('acme');
      expect(readModuleFiles().goMod).toBe(written.goMod);
      expect(readModuleFiles().goSum).toContain(requireClone().identity.sdkModulePath);

      const status = await runAll([
        'git init -q && git add -A 2>/dev/null',
        './scripts/build',
        'git status --porcelain',
      ]);
      expect(status).toContain('A  scripts/build');
      expect(status).not.toContain('??');
    },
    goColdBuildTimeoutMs,
  );

  it(
    'links and unlinks another version of the Go SDK',
    async () => {
      const { sdkModulePath, sdkVersion } = requireClone().identity;
      const lines = listShellBlocks('## Linking another version of the Go SDK').flat();

      await runAll(lines);
      expect(readModuleFiles().goMod).toContain(
        `replace ${sdkModulePath} => ${sdkModulePath} ${sdkVersion}`,
      );
      await runAll(['./scripts/unlink']);
      expect(readModuleFiles().goMod).toBe(written.goMod);
    },
    goColdBuildTimeoutMs,
  );

  it(
    'installs the CLI and runs the example of a command',
    async () => {
      await requireClone().publishCli();
      await runAll(listShellBlocks('### With Go').flat());
      const example = listShellBlocks('## Usage').at(-1)?.join('\n') ?? '';
      const { exitCode, stderr, stdout } = await requireClone().run(example, {
        ACME_API_KEY: 'secret',
        ACME_BASE_URL: origin,
      });

      expect(exitCode, stderr).toBe(0);
      expect(stdout).toContain('o1');
      expect(bodies).toHaveLength(1);
    },
    goColdBuildTimeoutMs,
  );
});
