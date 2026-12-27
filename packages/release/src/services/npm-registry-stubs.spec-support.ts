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
 * `publish`. `STUB_VIEW_ANSWER`, when set, is what every `view` prints before it
 * fails. `config get access` prints `STUB_NPM_ACCESS`, or npm's own `null`. `config set <key> <value>` appends `<key>=<value>` to `$HOME/.npmrc`, as npm writes its
 * user config.
 *
 * What the second npm publishes is remembered in `$HOME/published`, so a second run finds it; it fails for the package
 * `STUB_FAILING_PACKAGE` names. `STUB_NEW_PACKAGES` are
 * packages npm does not have, whatever versions it has of the others, and `STUB_SDK_STATUS` is what `access get status` says.
 * `STUB_DRY_RUN`, when set, is what every dry run of a publish prints. For `bin/check-npm-packages`: `STUB_NPM_PACKAGES` are the packages npm has,
 * `STUB_WRITABLE` those the user may write to and `STUB_MAINTAINED` those it maintains; `whoami` refuses the token
 * `refused-token`.
 */
const npmStub = `#!/usr/bin/env bash
echo "npm $*" >> "$STUB_LOG"
has_word() { [[ " $1 " == *" $2 "* ]]; }
if [[ "$1" == "whoami" ]]; then
  if [[ "$NPM_TOKEN" == "refused-token" ]]; then exit 1; fi
  echo "stub-user"
  exit 0
fi
if [[ "$1" == "access" && "$2" == "get" ]]; then
  if [[ -z "\${STUB_SDK_STATUS:-}" ]]; then echo '{"error":{"code":"E403"}}'; exit 1; fi
  echo "{\\"$4\\":\\"$STUB_SDK_STATUS\\"}"
  exit 0
fi
if [[ "$1" == "access" ]]; then
  if has_word "\${STUB_WRITABLE:-}" "$4"; then echo '{"stub-user":"read-write"}'; exit 0; fi
  echo '{"error":{"code":"E403"}}'
  exit 1
fi
if [[ "$1" == "view" && "$3" == "maintainers" ]]; then
  if ! has_word "\${STUB_NPM_PACKAGES:-}" "$2"; then echo '{"error":{"code":"E404"}}'; exit 1; fi
  if has_word "\${STUB_MAINTAINED:-}" "$2"; then echo '["stub-user <a@acme.example>"]'; else echo '["other <b@acme.example>"]'; fi
  exit 0
fi
if [[ "$1" == "view" ]] && grep -Fxq "$2" "$HOME/published" 2>/dev/null; then
  echo "\${2##*@}"
  exit 0
fi
if [[ "$1" == "view" ]] && has_word "\${STUB_NEW_PACKAGES:-}" "$2"; then
  echo '{"error":{"code":"E404"}}'
  exit 1
fi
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
  cat > "$3/node_modules/.bin/npm" <<'STUB'
#!/usr/bin/env bash
if [[ " $* " == *" --dry-run "* ]]; then
  echo "\${STUB_DRY_RUN-npm notice Publishing to https://registry.npmjs.org/ with tag latest and default access (dry-run)}" >&2
  exit 0
fi
echo "oidc-npm $*" >> "$STUB_LOG"
FOLDER="."
if [[ -d "$2" ]]; then FOLDER="$2"; fi
NAME="$(jq -r .name "$FOLDER/package.json")"
if [[ "$NAME" == "\${STUB_FAILING_PACKAGE:-}" ]]; then exit 1; fi
PUBLISHED="$NAME@$(jq -r .version "$FOLDER/package.json")"
echo "$PUBLISHED" >> "$HOME/published"
echo "published $PUBLISHED" >> "$STUB_LOG"
STUB
  chmod +x "$3/node_modules/.bin/npm"
fi
if [[ "$1" == "pkg" ]]; then echo "package.json changed" >> "$STUB_LOG"; fi
if [[ "$1" == "config" && "$2" == "get" ]]; then echo "\${STUB_NPM_ACCESS:-null}"; fi
if [[ "$1" == "config" && "$2" == "set" ]]; then
  echo "$3=$4" >> "$HOME/.npmrc"
fi
exit 0
`;

/**
 * The `gh` stub: records each call. `STUB_RELEASES` are the tags that have a release, separated by newlines, and
 * `STUB_ASSETS` the one asset it has, as `<name>:<state>`.
 */
const ghStub = `#!/usr/bin/env bash
echo "gh $*" >> "$STUB_LOG"
if [[ "$2" == "upload" && -n "\${STUB_UPLOAD_FAILS:-}" ]]; then echo "HTTP 422" >&2; exit 1; fi
if [[ "$2" != "view" ]]; then exit 0; fi
if [[ -z "$3" ]] || ! grep -Fxq -- "$3" <<< "$STUB_RELEASES"; then echo "release not found" >&2; exit 1; fi
if [[ "$*" == *"uploaded"* && "\${STUB_ASSETS:-}" == *":uploaded" ]]; then echo "\${STUB_ASSETS%:*}"; fi
exit 0
`;

/** The package manager stub: records the build. */
const packageManagerStub = `#!/usr/bin/env bash
echo "$(basename "$0") $*" >> "$STUB_LOG"
`;

/**
 * The `jq` stub, for a machine without jq: covers the filters `bin/publish-npm` and `bin/check-npm-packages` use, with
 * jq's `-r` (raw strings) and `-e` (exit 1 on `null` or `false`, 4 on no input), on a file or on stdin.
 */
const jqProgram = `
const { readFileSync } = require('node:fs');
const args = process.argv.slice(2);
const flags = args.filter((arg) => arg.startsWith('-'));
const named = args.indexOf('--arg');
const [user] = named === -1 ? [] : args.splice(named, 3).slice(2);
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
  '.publishConfig': () => (isObject ? input.publishConfig ?? null : process.exit(5)),
  '.publishConfig.access': () => (isObject ? input.publishConfig?.access ?? null : process.exit(5)),
  '.publishConfig // {} | keys | any(endswith("registry"))': () =>
    Object.keys(input.publishConfig ?? {}).some((key) => key.endsWith('registry')),
  '.[$name]': () => (isObject ? input[user] ?? null : process.exit(5)),
  '.error': () => (isObject ? input.error ?? null : process.exit(5)),
  '.[$user] // "none"': () => input[user] ?? 'none',
  'any(.[]?; split(" ")[0] == $user)': () =>
    (Array.isArray(input) ? input : []).some((entry) => entry.split(' ')[0] === user),
  'if type == "string" then . elif .error.code == "E404" then "new" else empty end': () => {
    if (typeof input === 'string') {
      return input;
    }
    return input?.error?.code === 'E404' ? 'new' : process.exit(0);
  },
  '.error | [.code, .summary] | map(strings) | join(": ")': () =>
    Array.isArray(input) || typeof input !== 'object'
      ? process.exit(5)
      : [input?.error?.code, input?.error?.summary].filter((part) => typeof part === 'string').join(': '),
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
  const programs = { gh: ghStub, npm: npmStub, pnpm: packageManagerStub, yarn: packageManagerStub };
  for (const [name, text] of Object.entries(programs)) {
    writeFileSync(join(stubs, name), text, { mode: 0o755 });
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
 * Runs `bash ./bin/publish-npm`, or another script of the SDK, in the scratch SDK, with only the stubs and the system tools on
 * `PATH`, so no real npm is reached.
 *
 * @param scratch - the scratch directory from {@link createScratchSdk}.
 * @param publishedVersions - the versions on the stub registry, oldest first.
 * @param credentials - `NPM_TOKEN` or `ACTIONS_ID_TOKEN_REQUEST_TOKEN`, as the job would set them.
 * @param command - the script and its arguments.
 * @returns the run, and the calls the stubs recorded, one per line.
 * @remarks
 * A launcher script sets the environment, so the spec never reads `process.env`: it drops any
 * credential the machine has, exports the stubs' settings, `HOME` and the given credentials, and puts the
 * stubs first on `PATH` (as a POSIX path, through `cygpath` where bash runs on Windows).
 */
export function runPublishScript(
  scratch: string,
  publishedVersions: readonly string[],
  credentials: Readonly<Record<string, string>>,
  command = './bin/publish-npm',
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
      // GitHub Actions sets the last two itself, and `bin/publish-npm` reads them.
      'unset GH_TOKEN GH_REPO RELEASE_TAG NPM_TOKEN ACTIONS_ID_TOKEN_REQUEST_TOKEN GITHUB_REPOSITORY GITHUB_SERVER_URL',
      ...exports,
      `stubs='${toPosix(join(scratch, 'stubs'))}'`,
      'if command -v cygpath > /dev/null; then stubs="$(cygpath -u "$stubs")"; fi',
      `PATH="$stubs:/usr/bin:/bin" exec bash ${command}`,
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
