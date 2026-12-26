import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { IPublishScriptRun } from '../interfaces/i-publish-script-run.js';

/** Node, as bash reaches it: forward slashes, so a Windows path survives the stub scripts. */
const nodePath = process.execPath.replaceAll('\\', '/');

/**
 * The `npm` stub: records each call, answers `view` from `STUB_PUBLISHED_VERSIONS` (space-separated,
 * oldest first; empty means the package was never published): `view <name>@<version> version` prints
 * the version when it is published, `view <name> version --json` the last one as JSON. On
 * `install --prefix <dir>` it places a second stub at `<dir>/node_modules/.bin/npm` that records
 * `publish`. `STUB_VIEW_ANSWER`, when set, is what every `view` prints before it fails. `config get access`
 * prints `STUB_NPM_ACCESS`, or npm's own `null`. `config set <key> <value>` appends `<key>=<value>` to `$HOME/.npmrc`, as npm writes its
 * user config.
 */
const npmStub = `#!/usr/bin/env bash
echo "npm $*" >> "$STUB_LOG"
if [[ "$1" == "view" ]]; then
  if [[ -n "\${STUB_VIEW_ANSWER+set}" ]]; then
    echo -n "$STUB_VIEW_ANSWER"
    exit 1
  fi
  if [[ -z "$STUB_PUBLISHED_VERSIONS" ]]; then
    echo '{"error":{"code":"E404","summary":"not in this registry"}}'
    exit 1
  fi
  if [[ "$4" != "--json" ]]; then
    for published in $STUB_PUBLISHED_VERSIONS; do
      if [[ "$2" == *"@$published" ]]; then echo "$published"; fi
    done
    exit 0
  fi
  last=""
  for published in $STUB_PUBLISHED_VERSIONS; do last="$published"; done
  echo "\\"$last\\""
  exit 0
fi
if [[ "$1" == "install" ]]; then
  mkdir -p "$3/node_modules/.bin"
  printf '#!/usr/bin/env bash\\necho "oidc-npm $*" >> "$STUB_LOG"\\n' > "$3/node_modules/.bin/npm"
  chmod +x "$3/node_modules/.bin/npm"
fi
if [[ "$1" == "pkg" ]]; then echo "package.json changed" >> "$STUB_LOG"; fi
if [[ "$1" == "config" && "$2" == "get" ]]; then echo "\${STUB_NPM_ACCESS:-null}"; fi
if [[ "$1" == "config" && "$2" == "set" ]]; then
  echo "$3=$4" >> "$HOME/.npmrc"
fi
exit 0
`;

/** The package manager stub: records the build. */
const packageManagerStub = `#!/usr/bin/env bash
echo "$(basename "$0") $*" >> "$STUB_LOG"
`;

/**
 * The `jq` stub, for a machine without jq: covers the filters `bin/publish-npm` uses, with
 * jq's `-r` (raw strings) and `-e` (exit 1 on `null` or `false`, 4 on no input), on a file or on stdin.
 */
const jqProgram = `
const { readFileSync } = require('node:fs');
const args = process.argv.slice(2);
const flags = args.filter((arg) => arg.startsWith('-'));
const [filter, file] = args.filter((arg) => !arg.startsWith('-'));
let input;
try {
  const text = readFileSync(file ?? 0, 'utf8');
  if (text.trim() === '') {
    process.exit(flags.includes('-e') ? 4 : 0);
  }
  input = JSON.parse(text);
} catch {
  process.exit(2);
}
const isObject = input !== null && typeof input === 'object';
const filters = {
  '.': () => input,
  '.name': () => (isObject ? input.name : process.exit(5)),
  '.version': () => (isObject ? input.version : process.exit(5)),
  '.repository': () => (isObject ? input.repository ?? null : process.exit(5)),
  '.publishConfig.access': () => (isObject ? input.publishConfig?.access ?? null : process.exit(5)),
  '.error': () => (isObject ? input.error ?? null : process.exit(5)),
  '.error.code == "E404"': () => (isObject ? input.error?.code === 'E404' : process.exit(5)),
};
const value = filters[filter]();
const isRaw = flags.includes('-r') && typeof value === 'string';
process.stdout.write((isRaw ? value : JSON.stringify(value)) + '\\n');
process.exit(flags.includes('-e') && (value === null || value === false) ? 1 : 0);
`;

/**
 * A scratch SDK root, `<scratch>/sdk`, holding `package.json` and the script, with the stubs in
 * `<scratch>/stubs`, the call log at `<scratch>/calls.log` and the run's `HOME` at `<scratch>/home`.
 *
 * @param script - the text of `bin/publish-npm`.
 * @param version - the version `package.json` declares.
 * @returns the scratch directory.
 */
export function createScratchSdk(script: string, version: string): string {
  const scratch = mkdtempSync(join(tmpdir(), 'stainlex-publish-npm-'));
  const sdk = join(scratch, 'sdk');
  const stubs = join(scratch, 'stubs');
  mkdirSync(join(sdk, 'bin'), { recursive: true });
  mkdirSync(stubs);
  mkdirSync(join(scratch, 'home'));
  writeFileSync(join(sdk, 'package.json'), JSON.stringify({ name: '@acme/sdk', version }));
  writeFileSync(join(sdk, 'bin/publish-npm'), script);
  writeFileSync(join(stubs, 'npm'), npmStub, { mode: 0o755 });
  for (const packageManager of ['pnpm', 'yarn']) {
    writeFileSync(join(stubs, packageManager), packageManagerStub, { mode: 0o755 });
  }
  writeFileSync(join(stubs, 'jq.cjs'), jqProgram);
  writeFileSync(
    join(stubs, 'jq'),
    `#!/usr/bin/env bash\nexec "${nodePath}" "$(dirname "$0")/jq.cjs" "$@"\n`,
    { mode: 0o755 },
  );
  writeFileSync(join(scratch, 'calls.log'), '');
  return scratch;
}

/**
 * Runs `bash ./bin/publish-npm` in the scratch SDK, with only the stubs and the system tools on
 * `PATH`, so no real npm is reached.
 *
 * @param scratch - the scratch directory from {@link createScratchSdk}.
 * @param publishedVersions - the versions on the stub registry, oldest first.
 * @param credentials - `NPM_TOKEN` or `ACTIONS_ID_TOKEN_REQUEST_TOKEN`, and the job's repository, as the job would set them.
 * @returns the run, and the calls the stubs recorded, one per line.
 * @remarks
 * A launcher script sets the environment, so the spec never reads `process.env`: it drops any
 * credential and repository the machine's job has, exports the stubs' settings, `HOME` and the given credentials, and puts the
 * stubs first on `PATH` (as a POSIX path, through `cygpath` where bash runs on Windows).
 */
export function runPublishScript(
  scratch: string,
  publishedVersions: readonly string[],
  credentials: Readonly<Record<string, string>>,
): IPublishScriptRun {
  const toPosix = (path: string): string => path.replaceAll('\\', '/');
  const exports = Object.entries({
    ...credentials,
    HOME: toPosix(join(scratch, 'home')),
    STUB_LOG: toPosix(join(scratch, 'calls.log')),
    STUB_PUBLISHED_VERSIONS: publishedVersions.join(' '),
  }).map(([name, value]) => `export ${name}='${value}'`);
  const launcherPath = join(scratch, 'launch');
  writeFileSync(
    launcherPath,
    [
      'unset NPM_TOKEN ACTIONS_ID_TOKEN_REQUEST_TOKEN GITHUB_SERVER_URL GITHUB_REPOSITORY',
      ...exports,
      `stubs='${toPosix(join(scratch, 'stubs'))}'`,
      'if command -v cygpath > /dev/null; then stubs="$(cygpath -u "$stubs")"; fi',
      'PATH="$stubs:/usr/bin:/bin" exec bash ./bin/publish-npm',
      '',
    ].join('\n'),
  );
  const run = spawnSync('bash', [toPosix(launcherPath)], {
    cwd: join(scratch, 'sdk'),
    encoding: 'utf8',
  });
  const calls = readFileSync(join(scratch, 'calls.log'), 'utf8').split('\n').filter(Boolean);
  return { run, calls };
}
