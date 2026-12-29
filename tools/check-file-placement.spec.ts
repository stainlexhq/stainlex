import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const checker = fileURLToPath(new URL('check-file-placement.mjs', import.meta.url));
const temporaryRoots: string[] = [];

/**
 * Writes one production source file importing a specifier into a throwaway repository, then runs the
 * checker over that repository as the gate does, in its own process.
 *
 * @param path the file's repo-relative path
 * @param specifier the module specifier it imports
 * @returns the checker's run
 */
async function checkImport(path: string, specifier: string): Promise<SpawnSyncReturns<string>> {
  const root = await mkdtemp(join(tmpdir(), 'stainlex-placement-spec-'));
  temporaryRoots.push(root);
  const absolutePath = join(root, ...path.split('/'));
  await mkdir(dirname(absolutePath), { recursive: true });
  await mkdir(join(root, 'apps'), { recursive: true });
  await writeFile(
    absolutePath,
    `import { value } from '${specifier}';\n\nexport const copy = value;\n`,
  );

  return spawnSync(process.execPath, [checker, '--root', root], { encoding: 'utf8' });
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => rm(root, { recursive: true })));
});

describe('check-file-placement', () => {
  const cliWriterPath = 'packages/targets/cli/src/services/cli.writer.ts';

  it('allows @stainlex/target-go/naming from a target', async () => {
    const run = await checkImport(cliWriterPath, '@stainlex/target-go/naming');

    expect(run.stdout).toContain('File placement and layering rules hold.');
    expect(run.status).toBe(0);
  });

  it('refuses @stainlex/target-go from a target', async () => {
    const run = await checkImport(cliWriterPath, '@stainlex/target-go');

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(`${cliWriterPath}: a target may import only`);
    expect(run.stdout).toContain("not '@stainlex/target-go'");
  });

  it('refuses a deep import of another target from a target', async () => {
    const run = await checkImport(cliWriterPath, '@stainlex/target-go/naming/extra');

    expect(run.status).toBe(1);
    expect(run.stdout).toContain("not '@stainlex/target-go/naming/extra'");
  });

  it('refuses @stainlex/sdk-json from a target', async () => {
    const run = await checkImport(cliWriterPath, '@stainlex/sdk-json');

    expect(run.status).toBe(1);
    expect(run.stdout).toContain("not '@stainlex/sdk-json'");
  });

  it("allows only the package's browser/ and interfaces/ from a browser script", async () => {
    const path = 'packages/status/src/browser/page-script.ts';
    const allowed = ['./page-notices.js', '../interfaces/i-time-mark.js'];
    const refused = ['@stainlex/monitor', 'node:fs', '../services/lease.service.js'];

    for (const specifier of allowed) {
      expect((await checkImport(path, specifier)).status).toBe(0);
    }
    for (const specifier of refused) {
      const run = await checkImport(path, specifier);
      expect(run.status).toBe(1);
      expect(run.stdout).toContain(`${path}: a browser file may import only`);
    }
  });

  it('refuses @stainlex/config from the docs target', async () => {
    const path = 'packages/targets/docs/src/services/docs.writer.ts';
    const run = await checkImport(path, '@stainlex/config');

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(`${path}: a target with no language profile may import only`);
    expect(run.stdout).toContain("not '@stainlex/config'");
  });

  it('refuses @stainlex/config from the openapi target', async () => {
    const path = 'packages/targets/openapi/src/services/openapi.writer.ts';
    const run = await checkImport(path, '@stainlex/config');

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(`${path}: a target with no language profile may import only`);
  });

  it("refuses another target's /naming subpath from the docs target (R56)", async () => {
    const path = 'packages/targets/docs/src/services/docs.writer.ts';
    const run = await checkImport(path, '@stainlex/target-go/naming');

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      `${path}: a target with no language profile may import only @stainlex/sdk-model, @stainlex/writer-kit`,
    );
  });

  it('places each new role noun in services', async () => {
    const roleNouns = [
      { packageName: 'status-runners', fileName: 'node-sqlite.status-database.ts' },
      { packageName: 'status-runners', fileName: 'folder.publish-target.ts' },
      { packageName: 'status-runners', fileName: 'smtp.status-mailer.ts' },
      { packageName: 'status-server', fileName: 'github.sign-in-method.ts' },
      { packageName: 'status-server', fileName: 'slack.team-alerter.ts' },
      { packageName: 'status-runners', fileName: 'node.dns-lookup.ts' },
      { packageName: 'status-server', fileName: 'web-crypto.secret-source.ts' },
    ];

    for (const { packageName, fileName } of roleNouns) {
      const suffix = fileName.slice(fileName.indexOf('.'));
      const placed = await checkImport(`packages/${packageName}/src/services/${fileName}`, 'ajv');
      const misplaced = await checkImport(`packages/${packageName}/src/${fileName}`, 'ajv');

      expect(placed.status).toBe(0);
      expect(misplaced.status).toBe(1);
      expect(misplaced.stdout).toContain(`${fileName}: *${suffix} belongs in services/`);
    }
  });

  it('holds only spec support in the test-support folder of the status packages', async () => {
    for (const packageName of ['status', 'status-server']) {
      const folder = `packages/${packageName}/src/test-support`;
      const support = await checkImport(`${folder}/contract.spec-support.ts`, 'vitest');
      const service = await checkImport(`${folder}/contract.service.ts`, 'vitest');

      expect(support.status).toBe(0);
      expect(service.status).toBe(1);
      expect(service.stdout).toContain('src/test-support/ holds only *.spec-support.ts files');
    }
  });

  it('still refuses any target from artefacts', async () => {
    const path = 'packages/artefacts/src/services/readme-file.service.ts';
    const run = await checkImport(path, '@stainlex/target-go/naming');

    expect(run.status).toBe(1);
    expect(run.stdout).toContain(
      `${path}: artefacts may not import a target package, not '@stainlex/target-go/naming'`,
    );
  });
});
