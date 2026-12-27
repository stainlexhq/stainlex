import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ISdkModel } from '@stainlex/sdk-model';
import { GoSurface } from '@stainlex/target-go/naming';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildCommandsModel, writeCliSources } from '../../test/commands-cli.js';

/** The first build's model: without the field the second one adds. */
const withoutQuantity = (model: ISdkModel): ISdkModel => ({
  ...model,
  resources: model.resources.map((resource) => ({
    ...resource,
    methods: resource.methods.map((method) => ({
      ...method,
      parameters: method.parameters.filter(({ wireName }) => wireName !== 'quantity'),
    })),
  })),
});

/** A regeneration is a merge of the branch `generated` into the user's own (F37), which git itself does. */
describe('a CLI repository with code of its own, regenerated (F37)', () => {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-cli-regeneration-'));
  const directory = join(root, 'cli');
  let model: ISdkModel;

  /** Runs git in the repository. */
  const git = (...args: string[]): string =>
    execFileSync(
      'git',
      ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', ...args],
      { cwd: directory, encoding: 'utf8' },
    );

  /** Reads one of its files. */
  const read = (path: string): string => readFileSync(join(directory, path), 'utf8');

  /** Commits every file on the current branch. */
  const commit = (message: string): void => {
    git('add', '-A');
    git('-c', 'core.autocrlf=false', 'commit', '-q', '-m', message);
  };

  beforeAll(async () => {
    model = await buildCommandsModel(GoSurface.v2);
    await writeCliSources(withoutQuantity(model), directory, join(root, 'sdk'));
    git('init', '-q', '-b', 'generated');
    git('config', 'core.autocrlf', 'false');
    commit('first build');
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the code, the ignore rules and the deletions of the user', async () => {
    git('checkout', '-q', '-b', 'main');
    writeFileSync(join(directory, 'pkg/cmd/custom.go'), 'package cmd\n');
    appendFileSync(join(directory, '.gitignore'), '/dist\n');
    appendFileSync(join(directory, 'scripts/build'), 'echo done\n');
    rmSync(join(directory, 'scripts/format'));
    commit('my own code');

    git('checkout', '-q', 'generated');
    expect(read('pkg/cmd/order.go')).not.toContain('"quantity"');
    await writeCliSources(model, directory, join(root, 'sdk'));
    commit('second build');
    git('checkout', '-q', 'main');
    git('merge', '-q', '--no-edit', 'generated');

    expect(read('pkg/cmd/order.go')).toContain('"quantity"');
    expect(read('pkg/cmd/custom.go')).toBe('package cmd\n');
    expect(read('.gitignore')).toMatch(/\n\/dist\n$/u);
    expect(read('scripts/build')).toMatch(/\necho done\n$/u);
    expect(git('ls-files', 'scripts/format')).toBe('');
    expect(git('status', '--porcelain')).toBe('');
  });

  it('changes nothing when the same input is built again', async () => {
    git('checkout', '-q', 'generated');
    await writeCliSources(model, directory, join(root, 'sdk'));

    expect(git('status', '--porcelain')).toBe('');
  });
});
