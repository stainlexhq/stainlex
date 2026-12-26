import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ISdkModel } from '@stainlex/sdk-model';
import { afterAll, describe, expect, it } from 'vitest';

import { buildAcmeFixtureModel } from '../test-support/sdk-pipeline.spec-support.js';
import { FileHeaderService } from './file-header.service.js';
import { TypeScriptExportsMapService } from './typescript-exports-map.service.js';
import { TypeScriptPackageFilesService } from './typescript-package-files.service.js';

/**
 * What npm reads in the generated `package.json` to publish it, and that a user's own fields survive the regeneration
 * that adds them (R81). The merge is git's, as `build --integrate` runs it (F37).
 */
const scratch = mkdtempSync(join(tmpdir(), 'stainlex-package-json-merge-'));
const acmeModel = await buildAcmeFixtureModel();

/** A `package.json`, as its fields. */
type IManifestFields = Record<string, object | string>;

/** Writes fields as the generator writes its JSON files. */
const toJson = (fields: IManifestFields): string => `${JSON.stringify(fields, null, 2)}\n`;

/** Writes the `package.json` of an SDK whose config names a repository, or none. */
function writeManifest(repositorySlug: string | null): string {
  const model: ISdkModel = {
    ...acmeModel,
    typescriptTarget: {
      target: 'typescript',
      packageName: 'acme',
      repositorySlug,
    },
  };
  const files = new TypeScriptPackageFilesService(
    new FileHeaderService(),
    new TypeScriptExportsMapService(),
  ).build(model, ['src/index.ts']);
  return files.find(({ path }) => path === 'package.json')?.content ?? '';
}

const generated = writeManifest('acme/acme-typescript');
const { repository, publishConfig, ...olderFields } = JSON.parse(generated) as IManifestFields;
/** What a version of stainlex before this one wrote. */
const generatedBefore = toJson(olderFields);

/** Merges the new `package.json` into a user's, as git does, and says whether git left a conflict for a person. */
function mergeInto(
  usersOwn: string,
  base = generatedBefore,
): { text: string; isConflict: boolean } {
  const paths = Object.entries({ usersOwn, base, generated }).map(([name, text]) => {
    const path = join(scratch, name);
    writeFileSync(path, text);
    return path;
  });
  const merge = spawnSync('git', ['merge-file', '--stdout', ...paths], { encoding: 'utf8' });
  return { text: merge.stdout, isConflict: merge.status !== 0 };
}

/** Puts fields into a `package.json` after the field of the given name. */
function insertAfter(text: string, name: string, fields: IManifestFields): string {
  const entries = Object.entries(JSON.parse(text) as IManifestFields);
  const position = entries.findIndex(([key]) => key === name) + 1;
  return toJson(Object.fromEntries(entries.toSpliced(position, 0, ...Object.entries(fields))));
}

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('what npm reads to publish the generated package.json', () => {
  it('names the repository of the config, and none without one', () => {
    expect(repository).toEqual({
      type: 'git',
      url: 'git+https://github.com/acme/acme-typescript.git',
    });
    expect(publishConfig).toEqual({ access: 'public' });
    expect(JSON.parse(writeManifest(null))).not.toHaveProperty('repository');
  });

  it('reaches an SDK that was released since, without a conflict', () => {
    const released = generatedBefore.replace('0.1.0-alpha.1', '1.4.0');
    const { text, isConflict } = mergeInto(released);

    expect(isConflict).toBe(false);
    expect(JSON.parse(text)).toMatchObject({ version: '1.4.0', repository, publishConfig });
  });

  const usersFields: IManifestFields = {
    repository: 'github:acme/monorepo',
    publishConfig: { access: 'restricted', registry: 'https://npm.acme.example/' },
  };

  it.each(['license', 'type', 'files', 'exports'])('leaves what a user wrote after %s', (name) => {
    const { text, isConflict } = mergeInto(insertAfter(generatedBefore, name, usersFields));

    expect(isConflict).toBe(false);
    expect(JSON.parse(text)).toMatchObject(usersFields);
  });

  it('leaves what a user wrote after description to a person, who sees both', () => {
    const users = insertAfter(generatedBefore, 'description', usersFields);
    const { text, isConflict } = mergeInto(users);

    expect(isConflict).toBe(true);
    expect(text).toContain('github:acme/monorepo');
  });

  it('leaves what a user changed in fields an earlier generator wrote', () => {
    const { text, isConflict } = mergeInto(
      toJson({ ...(JSON.parse(generated) as IManifestFields), ...usersFields }),
      generated,
    );

    expect(isConflict).toBe(false);
    expect(JSON.parse(text)).toMatchObject(usersFields);
  });
});
