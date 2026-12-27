import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

import type {
  ISupportMatrixInput,
  ISupportMatrixWriter,
} from './interfaces/support-matrix.interface.ts';
import { renderSupportMatrix, toSupportMatrixTarget } from './lib/support-matrix-render.mjs';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const generator = join(repositoryRoot, 'tools', 'generate-support-matrix.mjs');
const temporaryRoots: string[] = [];

/**
 * Runs the generator as the gate does, in its own process, against a throwaway repository.
 *
 * @param root the directory whose `docs/targets` is read or written, passed as `--root`
 * @param extraArguments further flags, such as `--check`
 */
function runGenerator(root: string, ...extraArguments: string[]): SpawnSyncReturns<string> {
  return spawnSync(process.execPath, [generator, '--root', root, ...extraArguments], {
    encoding: 'utf8',
  });
}

/**
 * A small input: two targets, rows deliberately out of id order.
 *
 * @param evidence the evidence status of the row `method.alpha`
 */
function inputWith(evidence: string): ISupportMatrixInput {
  return {
    artefactKinds: ['readme', 'migrationGuide'],
    migrationKeys: [{ key: 'targets.python.options.migration', target: 'python' }],
    targetsWithoutWriter: ['ruby'],
    targets: [
      {
        name: 'python',
        releaseState: 'shipped',
        writtenArtefacts: ['readme'],
        registry: [
          {
            id: 'method.zulu',
            row: {
              kind: 'notYetWritten',
              userPhrase: 'zulu | thing',
              owner: 'F22 (M5)',
              evidence: 'seen',
            },
          },
          {
            id: 'method.alpha',
            row: { kind: 'notYetWritten', userPhrase: 'alpha thing', owner: 'F22 (M5)', evidence },
          },
        ],
      },
      { name: 'go', releaseState: 'shipped', writtenArtefacts: ['readme'], registry: [] },
    ],
  };
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true })));
});

describe('generate-support-matrix', () => {
  it('orders targets and rows by name and id, whatever order the registry lists them in', () => {
    const page = renderSupportMatrix(inputWith('seen'));

    expect(page.indexOf('`go`')).toBeLessThan(page.indexOf('`python`'));
    expect(page.indexOf('`method.alpha`')).toBeLessThan(page.indexOf('`method.zulu`'));
    expect(page).toContain(String.raw`zulu \| thing`);
    expect(page).not.toContain('\r');
  });

  it('shows an unseen row in user words, leaves out the owner column and refuses a status it has no label for', () => {
    expect(renderSupportMatrix(inputWith('unseen'))).toMatch(
      /`method.alpha` \| alpha thing \| No Stainless SDK shows this shape \|/u,
    );
    const page = renderSupportMatrix(inputWith('unseen'));
    expect(page).toContain('| Row | Not supported | Evidence |');
    expect(page).toContain('Everything not listed on this page is written.');
    expect(page).not.toContain('F22 (M5)');
    expect(() => renderSupportMatrix(inputWith('guessed'))).toThrow('Unknown evidence status');
  });

  it('accepts a stub writer with no language profile, and lists no artefacts for it', () => {
    const docsWriter: ISupportMatrixWriter = { target: 'docs', releaseState: 'preview' };
    const docs = toSupportMatrixTarget(docsWriter, []);
    const input = inputWith('seen');
    const page = renderSupportMatrix({ ...input, targets: [...input.targets, docs] });

    expect(docs).toEqual({
      name: 'docs',
      releaseState: 'preview',
      writtenArtefacts: null,
      registry: [],
    });
    expect(page).toContain(
      '| `docs` | preview | not applicable: no language profile | not applicable: no language profile |',
    );
    expect(page).toContain('## docs: shapes not written yet');
    expect(page).toContain('go and python write none');
    expect(page).not.toContain('docs write');
  });

  it('reads the artefacts of a writer with a language profile', () => {
    const goWriter: ISupportMatrixWriter = {
      target: 'go',
      releaseState: 'shipped',
      languageProfile: { artefactSupport: { writtenArtefacts: ['readme'] } },
    };

    expect(toSupportMatrixTarget(goWriter, []).writtenArtefacts).toEqual(['readme']);
  });

  it('lists a written but unconfirmed form apart, and never counts it as refused', () => {
    const input = inputWith('seen');
    const [python, ...others] = input.targets;
    if (python === undefined) {
      throw new Error('the input has no target');
    }
    const page = renderSupportMatrix({
      ...input,
      targets: [
        {
          ...python,
          unconfirmedForms: [
            { id: 'zeta', description: 'zeta | form' },
            { id: 'eta', description: 'eta form' },
          ],
        },
        ...others,
      ],
    });
    const [refusals = '', forms = ''] = page.split('## python: written in an unconfirmed form');

    expect(refusals).toContain('2 shapes are refused');
    expect(refusals).not.toContain('eta form');
    expect(forms).toContain('These 2 forms are written.');
    expect(forms.indexOf('eta form')).toBeLessThan(forms.indexOf('zeta \\| form'));
    expect(renderSupportMatrix(input)).not.toContain('unconfirmed form');
  });

  it('lists a shape that is left out with a Warning apart, and never counts it as refused (M10 task 823)', () => {
    const input = inputWith('seen');
    const [python, ...others] = input.targets;
    const [zulu, ...refused] = python?.registry ?? [];
    if (python === undefined || zulu === undefined) {
      throw new Error('the input has no target with a row');
    }
    const leftOut = { ...zulu, row: { ...zulu.row, isLeftOutWithWarning: true } };
    const page = renderSupportMatrix({
      ...input,
      targets: [{ ...python, registry: [leftOut, ...refused] }, ...others],
    });
    const [refusals = '', leftOutSection = ''] = page.split('## python: left out with a Warning');

    expect(refusals).toContain('1 shapes are refused, in 1 kinds.');
    expect(refusals).not.toContain('method.zulu');
    expect(leftOutSection).toContain('| `method.zulu` | zulu \\| thing |');
    expect(renderSupportMatrix(input)).not.toContain('left out with a Warning');
  });

  it('lists what the CLI refuses, leaves out and writes in an unconfirmed form', async () => {
    const page = await readFile(
      join(repositoryRoot, 'docs', 'targets', 'support-matrix.md'),
      'utf8',
    );
    const [, afterRefusals = ''] = page.split('## cli: shapes not written yet');
    const [refusals = '', afterLeftOut = ''] = afterRefusals.split(
      '## cli: left out with a Warning',
    );
    const [leftOut = '', forms = ''] = afterLeftOut.split('## cli: written in an unconfirmed form');

    expect(refusals).toContain('target.commandNameCollision');
    expect(refusals).not.toContain('method.unsupported');
    for (const row of ['ContentType', 'Cookie', 'MethodType']) {
      expect(leftOut).toContain(`method.unsupported${row}`);
    }
    for (const row of ['U-1', 'U-2', 'U-3']) {
      expect(forms).toContain(`| \`${row}\` |`);
    }
  });

  it('changes the page when a registry row changes', () => {
    expect(renderSupportMatrix(inputWith('seen'))).not.toBe(
      renderSupportMatrix(inputWith('unseen')),
    );
  });

  it('fails --check on a missing or stale page, changes nothing, and passes once regenerated', async () => {
    const root = await mkdtemp(join(tmpdir(), 'stainlex-support-matrix-spec-'));
    temporaryRoots.push(root);
    const page = join(root, 'docs', 'targets', 'support-matrix.md');

    const missingRun = runGenerator(root, '--check');
    expect(missingRun.status).toBe(1);
    expect(missingRun.stdout).toContain('docs/targets/support-matrix.md: stale or missing');
    await expect(readFile(page, 'utf8')).rejects.toThrow();

    expect(runGenerator(root).status).toBe(0);
    expect(runGenerator(root, '--check').status).toBe(0);

    const generated = await readFile(page, 'utf8');
    await writeFile(page, generated.replace('Evidence |', 'Proof |'));
    expect(runGenerator(root, '--check').status).toBe(1);
    expect(await readFile(page, 'utf8')).not.toBe(generated);

    expect(runGenerator(root).status).toBe(0);
    expect(await readFile(page, 'utf8')).toBe(generated);
  }, 60_000);

  it('reads every target package and every exported refusal registry', async () => {
    const page = await readFile(
      join(repositoryRoot, 'docs', 'targets', 'support-matrix.md'),
      'utf8',
    );
    const directories = await readdir(join(repositoryRoot, 'packages', 'targets'));

    for (const directory of directories) {
      const index = await readFile(
        join(repositoryRoot, 'packages', 'targets', directory, 'src', 'index.ts'),
        'utf8',
      );
      const registries = [...index.matchAll(/(\w+RefusalRegistry)/gu)].map((match) => match[1]);

      expect(new Set(registries).size, `${directory} exports one refusal registry`).toBe(1);
      expect(page).toContain(`## ${directory}: shapes not written yet`);
    }
  });

  it("groups the refusals of the MCP server option under the option's own heading", async () => {
    const page = await readFile(
      join(repositoryRoot, 'docs', 'targets', 'support-matrix.md'),
      'utf8',
    );
    const [, group = ''] = page.split('### `typescript`: MCP server (TypeScript option)\n');

    expect(group.split('\n#', 1)[0]?.match(/^\| `[^`]+`/gmu)).toEqual([
      '| `mcpServer.mcpCredentialWithoutEnvironmentVariable`',
      '| `mcpServer.mcpDockerImageWithoutName`',
      '| `mcpServer.mcpDockerReleaseEnvironment`',
      '| `mcpServer.mcpToolNameCollision`',
    ]);
    expect(page).not.toContain('kind.mcp');
  });

  it('lists the docs rows in the support matrix', async () => {
    const page = await readFile(
      join(repositoryRoot, 'docs', 'targets', 'support-matrix.md'),
      'utf8',
    );
    const docsSection = page.slice(page.indexOf('## docs: shapes not written yet'));

    expect(docsSection).toContain('webhook events get no reference page');
    expect(docsSection).toContain('an example response that is not JSON is shown as plain text');
    expect(docsSection).toContain('only one SDK version is documented');
  });

  it('keeps the committed page equal to the registries', () => {
    expect(runGenerator(repositoryRoot, '--check').status).toBe(0);
  }, 60_000);
});
