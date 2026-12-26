import { mockLogFileName } from './script-output.constant.js';

/**
 * The mock server the generated `scripts/mock` and `scripts/test` start: Steady at the pinned version,
 * shared by the Python and Go targets, whose O-vintage templates are the same shell (Python
 * `O scripts/mock:33@b90fe1f`; Go `O scripts/mock:8,33@f279718`). The design keeps the vintage's mock
 * server in generated output (D103 item 8). Prism is stainlex's own tests' server, never written here.
 */
export const steadyPackage = '@stdy/cli@0.22.1';

/** The command that runs Steady through npm, without installing it (`O scripts/mock:33@b90fe1f`). */
export const steadyCommand = `npm exec --package=${steadyPackage} -- steady`;

/**
 * The four validator flags Steady takes, which the generated tests' requests must satisfy: the SDK's
 * array and object query formats, each given for the query string and for forms (`O scripts/mock:35@b90fe1f`).
 * Both pairs carry the same value in A and O, so one value feeds both. Whether Steady accepts
 * `indices` and `dots` is UNCONFIRMED: no observed SDK uses them.
 *
 * @param arrayFormat - `query_settings.array_format`.
 * @param nestedFormat - `query_settings.nested_format`.
 * @returns the flags, space separated.
 */
export const renderValidatorFlags = (arrayFormat: string, nestedFormat: string): string =>
  [
    `--validator-query-array-format=${arrayFormat}`,
    `--validator-form-array-format=${arrayFormat}`,
    `--validator-query-object-format=${nestedFormat}`,
    `--validator-form-object-format=${nestedFormat}`,
  ].join(' ');

/**
 * `scripts/mock` after the opening: the spec comes from the first argument, else from the
 * `openapi_spec_url` line of `.stats.yml` (`A scripts/mock:7-18@40155da`). Steady runs in the foreground, or
 * with `--daemon` in the background, waiting up to 30 s for its health path (`A scripts/mock:23-52@40155da`,
 * `O scripts/mock:29-60@b90fe1f`). The port is `STAINLESS_MOCK_PORT`, else 4010 (`O scripts/mock:29@b90fe1f`).
 * Three things in O's script are not written, and the omissions are UNCONFIRMED against Stainless's intent: the
 * `--install` branch that only pre-fetches Steady (`O scripts/mock:7-10@b90fe1f`), the
 * `STAINLESS_OPENAPI_SPEC_URL` fallback (`:15-16`) and the embedded, gzipped copy of the spec (`:18-23`). stainlex has
 * no spec URL to embed and `.stats.yml` carries none, so without an argument the script stops and says so. That makes
 * the generated CI `test` job fail until the customer adds `openapi_spec_url` to `.stats.yml` or sets
 * `TEST_API_BASE_URL` (an open item, F22 scripts notes). The Go target makes the same three choices for
 * O's Go script, which has the same three parts (`O scripts/mock:7-24@f279718`).
 *
 * @param validatorFlags - the Steady validator flags.
 * @returns the lines.
 */
export const renderMockScriptLines = (validatorFlags: string): string[] => [
  'if [[ -n "$1" && "$1" != \'--\'* ]]; then',
  '  URL="$1"',
  '  shift',
  'else',
  `  URL="$(grep 'openapi_spec_url' .stats.yml 2>/dev/null | cut -d' ' -f2)"`,
  'fi',
  '',
  '# Stop here when there is no spec to serve',
  'if [ -z "$URL" ]; then',
  '  echo "Error: No OpenAPI spec path/url provided or found in .stats.yml"',
  '  exit 1',
  'fi',
  '',
  `echo "==> Starting mock server with URL \${URL}"`,
  '',
  `MOCK_PORT="\${STAINLESS_MOCK_PORT:-4010}"`,
  '',
  'if [ "$1" == "--daemon" ]; then',
  '  # Pre-install the package so the download does not eat into the startup timeout',
  `  ${steadyCommand} --version`,
  '',
  `  ${steadyCommand} --host 127.0.0.1 -p "$MOCK_PORT" ${validatorFlags} "$URL" &> ${mockLogFileName} &`,
  '',
  '  # Wait for the server to come online via its health endpoint (max 30s)',
  '  echo -n "Waiting for server"',
  '  attempts=0',
  '  while ! curl --silent --fail "http://127.0.0.1:$MOCK_PORT/_x-steady/health" >/dev/null 2>&1; do',
  '    if ! kill -0 $! 2>/dev/null; then',
  '      echo',
  `      cat ${mockLogFileName}`,
  '      exit 1',
  '    fi',
  '    attempts=$((attempts + 1))',
  '    if [ "$attempts" -ge 300 ]; then',
  '      echo',
  '      echo "Timed out waiting for Steady server to start"',
  `      cat ${mockLogFileName}`,
  '      exit 1',
  '    fi',
  '    echo -n "."',
  '    sleep 0.1',
  '  done',
  '',
  '  echo',
  'else',
  `  ${steadyCommand} --host 127.0.0.1 -p "$MOCK_PORT" ${validatorFlags} "$URL"`,
  'fi',
];

/**
 * `scripts/test` after the opening, up to the test runs: start the mock unless `TEST_API_BASE_URL` points
 * at a server or one already answers, say so when none does, and point the tests at a mock on
 * `STAINLESS_MOCK_PORT` (Python `O scripts/test:7-61@b90fe1f`; Go `O scripts/test:7-59@f279718`). The mock
 * is started directly, as `A scripts/test:33@40155da` does: `scripts/mock` is written executable. Each
 * target's own test runs follow these lines.
 *
 * @param validatorFlags - the Steady validator flags the error message shows.
 * @returns the lines.
 */
export const renderMockTestPreludeLines = (validatorFlags: string): string[] => [
  "RED='\\033[0;31m'",
  "GREEN='\\033[0;32m'",
  "YELLOW='\\033[0;33m'",
  "NC='\\033[0m' # No Color",
  '',
  `MOCK_PORT="\${STAINLESS_MOCK_PORT:-4010}"`,
  '',
  'function steady_is_running() {',
  '  curl --silent "http://127.0.0.1:$MOCK_PORT/_x-steady/health" >/dev/null 2>&1',
  '}',
  '',
  'kill_server_on_port() {',
  '  pids=$(lsof -t -i tcp:"$1" || echo "")',
  '  if [ "$pids" != "" ]; then',
  '    kill "$pids"',
  '    echo "Stopped $pids."',
  '  fi',
  '}',
  '',
  'function is_overriding_api_base_url() {',
  '  [ -n "$TEST_API_BASE_URL" ]',
  '}',
  '',
  'if ! is_overriding_api_base_url && ! steady_is_running ; then',
  '  # When this script exits, make sure the background mock server process is killed',
  '  trap \'kill_server_on_port "$MOCK_PORT"\' EXIT',
  '',
  '  # Start the mock server',
  '  ./scripts/mock --daemon',
  'fi',
  '',
  'if is_overriding_api_base_url ; then',
  `  echo -e "\${GREEN}✔ Running tests against \${TEST_API_BASE_URL}\${NC}"`,
  '  echo',
  'elif ! steady_is_running ; then',
  `  echo -e "\${RED}ERROR:\${NC} The test suite will not run without a mock Steady server"`,
  '  echo -e "running against your OpenAPI spec."',
  '  echo',
  '  echo -e "To run the server, pass in the path or url of your OpenAPI"',
  '  echo -e "spec to the steady command:"',
  '  echo',
  `  echo -e "  \\$ \${YELLOW}${steadyCommand} path/to/your.openapi.yml --host 127.0.0.1 -p $MOCK_PORT ${validatorFlags}\${NC}"`,
  '  echo',
  '',
  '  exit 1',
  'else',
  `  echo -e "\${GREEN}✔ Mock steady server is running with your OpenAPI spec\${NC}"`,
  '  echo',
  'fi',
  '',
  `if [ -n "\${STAINLESS_MOCK_PORT:-}" ] && ! is_overriding_api_base_url ; then`,
  '  export TEST_API_BASE_URL="http://127.0.0.1:$MOCK_PORT"',
  'fi',
  '',
];
