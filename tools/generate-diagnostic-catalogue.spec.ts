import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const repositoryRoot = fileURLToPath(new URL('..', import.meta.url));
const stainlessPath = 'wiki/03-stainless-reference/diagnostics-catalogue.md';
const stainlexPath = 'wiki/02-spec/f04-diagnostics.md';
const stainlessConstantPath =
  'packages/diagnostics/src/constants/stainless-diagnostics.constant.ts';
const stainlexConstantPath = 'packages/diagnostics/src/constants/stainlex-diagnostics.constant.ts';

/** The Stainless catalogue page with one category and the given code rows. */
function stainlessPageWith(rows: readonly string[]): string {
  return [
    '## Owning feature by category',
    '',
    '| Category prefix | Stainlex owner |',
    '|---|---|',
    '| `Endpoint` | [F6](../02-spec/f06-resources-and-methods.md) |',
    '',
    '## Every documented code',
    '',
    '| Code | Sev | Meaning (paraphrased) |',
    '|---|---|---|',
    ...rows,
    '',
    '## Open items',
    '',
  ].join('\n');
}

/** F4's stainlex-only table with the given code rows. */
function stainlexPageWith(rows: readonly string[]): string {
  return [
    '### Stainlex-only codes',
    '',
    '| Code | Severity | Raised when | Specified on |',
    '|---|---|---|---|',
    ...rows,
    '',
    '**Out of scope**',
    '',
  ].join('\n');
}

const notFoundRow = '| `Endpoint/NotFound` | E | A configured endpoint does not exist. |';
const schemaViolationRow =
  "| `Config/SchemaViolation` | Error | A value fails the `schema`, as in the user's file | [F2](f02-config-file.md) |";

/** A generator run over a scratch repository. */
interface IGeneratorRun {
  /** The scratch repository's root. */
  readonly root: string;
  /** The generator's process result. */
  readonly run: SpawnSyncReturns<string>;
}

const temporaryRoots: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

/**
 * Writes a repository holding the two wiki pages and runs the generator over it.
 *
 * @param stainlessPage - the Stainless catalogue page.
 * @param stainlexPage - the F4 page.
 * @returns the repository's root and the generator's run.
 */
async function generate(stainlessPage: string, stainlexPage: string): Promise<IGeneratorRun> {
  const root = await mkdtemp(join(tmpdir(), 'stainlex-catalogue-generator-'));
  temporaryRoots.push(root);
  for (const [path, content] of [
    [stainlessPath, stainlessPage],
    [stainlexPath, stainlexPage],
  ] as const) {
    const file = join(root, ...path.split('/'));
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  const run = spawnSync(
    process.execPath,
    [join(repositoryRoot, 'tools', 'generate-diagnostic-catalogue.mjs'), '--root', root],
    { encoding: 'utf8' },
  );
  return { root, run };
}

/** Reads a generated constant file. */
function readConstant(root: string, path: string): Promise<string> {
  return readFile(join(root, ...path.split('/')), 'utf8');
}

describe('generate-diagnostic-catalogue meanings (M11 task 844)', () => {
  it('fails on a row with an empty meaning', async () => {
    const { run } = await generate(
      stainlessPageWith([notFoundRow, '| `Endpoint/IsIgnored` | N |  |']),
      stainlexPageWith([schemaViolationRow]),
    );

    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain('Endpoint/IsIgnored has an empty meaning');
  });

  it('reads the F4 Raised when column as the meaning', async () => {
    const { root, run } = await generate(
      stainlessPageWith([notFoundRow]),
      stainlexPageWith([schemaViolationRow]),
    );

    expect(run.status).toBe(0);
    expect(await readConstant(root, stainlexConstantPath)).toContain(
      "meaning: 'A value fails the `schema`, as in the user\\'s file' },",
    );
    expect(await readConstant(root, stainlessConstantPath)).toContain(
      "meaning: 'A configured endpoint does not exist.' },",
    );
  });

  it('redacts stainless_api_key in a meaning', async () => {
    const { root, run } = await generate(
      stainlessPageWith([notFoundRow]),
      stainlexPageWith([
        '| `Migration/HostedServiceKey` | Note | The action inputs `stainless_api_key` and STAINLESS_API_KEY raise it | [key mapping](../04-migration/key-mapping.md) |',
      ]),
    );

    expect(run.status).toBe(0);
    const constant = await readConstant(root, stainlexConstantPath);
    expect(constant.toLowerCase()).not.toContain('stainless_api_key');
    expect(constant).toContain(
      "meaning: 'The action inputs the hosted API key and the hosted API key raise it' },",
    );
  });
});
