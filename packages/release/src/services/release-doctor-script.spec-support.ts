import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Runs `bash ./bin/check-release-environment` in a scratch directory, with only the given secrets set.
 *
 * @param script - the text of `bin/check-release-environment`.
 * @param secrets - the secrets the job would pass, by variable name.
 * @param prepare - writes what the check reads into the repository's folder.
 * @returns the finished process and the text of every file the run left in the scratch directory
 *   other than the script and the launcher (which holds the secrets, as the job's environment does).
 * @remarks
 * A launcher script sets the environment, so the spec never reads `process.env`: it drops any token
 * the machine has, then exports the given secrets.
 */
export function runReleaseDoctorScript(
  script: string,
  secrets: Readonly<Record<string, string>>,
  prepare: (directory: string) => void = () => undefined,
): { run: SpawnSyncReturns<string>; writtenFiles: string[] } {
  const scratch = mkdtempSync(join(tmpdir(), 'stainlex-release-doctor-'));
  mkdirSync(join(scratch, 'sdk/bin'), { recursive: true });
  writeFileSync(join(scratch, 'sdk/bin/check-release-environment'), script);
  prepare(join(scratch, 'sdk'));
  const launcherPath = join(scratch, 'launch').replaceAll('\\', '/');
  writeFileSync(
    launcherPath,
    [
      'unset STAINLEX_RELEASE_TOKEN NPM_TOKEN PYPI_TOKEN MACOS_SIGN_P12 MACOS_SIGN_PASSWORD MACOS_NOTARY_KEY MACOS_NOTARY_KEY_ID MACOS_NOTARY_ISSUER_ID',
      ...Object.entries(secrets).map(([name, value]) => `export ${name}='${value}'`),
      'exec bash ./bin/check-release-environment',
      '',
    ].join('\n'),
  );
  const run = spawnSync('bash', [launcherPath], { cwd: join(scratch, 'sdk'), encoding: 'utf8' });
  const writtenFiles = readdirSync(scratch, { recursive: true, withFileTypes: true })
    .filter(
      (entry) =>
        entry.isFile() && entry.name !== 'launch' && entry.name !== 'check-release-environment',
    )
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), 'utf8'));
  return { run, writtenFiles };
}
