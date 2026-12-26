import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { acmeFixtureDirectory, buildModel } from '../test-support/sdk-pipeline.spec-support.js';
import { FileHeaderService } from './file-header.service.js';
import { TypeScriptExportsMapService } from './typescript-exports-map.service.js';
import { TypeScriptPackageFilesService } from './typescript-package-files.service.js';

/**
 * Who may see an SDK and which repository it names are the user's to say, so the generated `package.json` holds neither
 * `publishConfig` nor `repository`, and a user's own survive a regeneration (F39, R89). The merge is git's, as
 * `build --integrate` runs it (F37).
 */
const scratch = mkdtempSync(join(tmpdir(), 'stainlex-package-json-merge-'));

/** A `package.json`, as its fields. */
type IManifestFields = Record<string, object | string>;

/** Writes fields as the generator writes its JSON files. */
const toJson = (fields: IManifestFields): string => `${JSON.stringify(fields, null, 2)}\n`;

const packageLine = 'typescript: { package_name: acme }';
const acmeConfig = readFileSync(join(acmeFixtureDirectory, 'stainless.yml'), 'utf8');
const model = await buildModel(
  scratch,
  readFileSync(join(acmeFixtureDirectory, 'openapi.yml'), 'utf8'),
  acmeConfig.replace(
    packageLine,
    "typescript: { package_name: '@acme/sdk', production_repo: acme/acme-typescript, publish: { npm: true } }",
  ),
);
const generated =
  new TypeScriptPackageFilesService(new FileHeaderService(), new TypeScriptExportsMapService())
    .build(model, ['src/index.ts'])
    .find(({ path }) => path === 'package.json')?.content ?? '';
const generatedFields = JSON.parse(generated) as IManifestFields;
/** What stainlex 0.3.0 wrote: every field but the two a user owns. */
const generatedBefore = toJson(
  Object.fromEntries(
    Object.entries(generatedFields).filter(
      ([name]) => name !== 'publishConfig' && name !== 'repository',
    ),
  ),
);

const usersFields: IManifestFields = {
  repository: 'github:acme/monorepo',
  publishConfig: { access: 'restricted', registry: 'https://npm.acme.example/' },
};

/** Regenerates over a user's `package.json`, as git merges it; `null` when git leaves a conflict. */
function regenerateOver(usersOwn: string): string | null {
  const paths = Object.entries({ usersOwn, generatedBefore, generated }).map(([name, text]) => {
    const path = join(scratch, name);
    writeFileSync(path, text);
    return path;
  });
  const merge = spawnSync('git', ['merge-file', '--stdout', ...paths], { encoding: 'utf8' });
  return merge.status === 0 ? merge.stdout : null;
}

/** Puts the user's fields into the released `package.json` after the field of the given name. */
function insertAfter(name: string): string {
  const entries = Object.entries<object | string>({
    ...(JSON.parse(generatedBefore) as IManifestFields),
    version: '1.4.0',
  });
  const position = entries.findIndex(([key]) => key === name) + 1;
  return toJson(Object.fromEntries(entries.toSpliced(position, 0, ...Object.entries(usersFields))));
}

afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('the publishConfig and repository of package.json (F39, R89)', () => {
  it('are never generated, also for a config that publishes and names its repository', () => {
    expect(generatedFields).toMatchObject({ name: '@acme/sdk' });
    expect(generated).toBe(generatedBefore);
  });

  it.each(Object.keys(JSON.parse(generatedBefore) as IManifestFields))(
    "stay the user's own, each named once, when they were written after %s",
    (name) => {
      const usersOwn = insertAfter(name);

      expect(regenerateOver(usersOwn)).toBe(usersOwn);
    },
  );
});
