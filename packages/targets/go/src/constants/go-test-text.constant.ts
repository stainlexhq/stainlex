import type { IMethodModel, ITestSettingsModel } from '@stainlex/sdk-model';

import type { IGoTestOmission } from '../interfaces/i-go-test-omission.js';
import { toGoStringLiteral } from './go-string-literal.constant.js';

/**
 * The address the generated mock tests call unless `TEST_API_BASE_URL` names another, the port
 * `scripts/mock` serves on (O:stop_test.go:17-20@f279718).
 */
const defaultMockBaseUrl = 'http://localhost:4010';

/** The line that skips a mock test under `disable_mock_tests` (H:instance_test.go:18@8dd4897). */
const mockTestsDisabledLine = '\tt.Skip("Mock server tests are disabled")';

/** The line breaks of a reason, and the blanks beside them, which are joined onto one line. */
const lineBreakPattern = /\s*[\r\n]+\s*/g;

/**
 * The line that skips a test with a reason, in K's form (K:audience_test.go:17@4b86a0d).
 *
 * @param reason - why.
 * @returns the line.
 */
const renderSkipLine = (reason: string): string =>
  `\tt.Skip(${toGoStringLiteral(`skipped: ${reason.trim().replaceAll(lineBreakPattern, ' ')}`)})`;

/**
 * The line that skips a test, if any: a method's own `skip_test_reason` first, as in the other targets,
 * else under `disable_mock_tests` every mock test is skipped, else a test a required value of which is not
 * written is skipped with the reason, in stainlex's own words.
 *
 * @param method - the method the test calls.
 * @param testSettings - the SDK's test settings, `disable_mock_tests` among them.
 * @param blocking - the required values not written, in argument order.
 * @returns the line, or none.
 */
export const listSkipLines = (
  { goSkipTestReason }: IMethodModel,
  { isMockTestDisabled }: ITestSettingsModel,
  blocking: readonly IGoTestOmission[],
): string[] => {
  if (goSkipTestReason !== null) {
    return [renderSkipLine(goSkipTestReason)];
  }
  if (isMockTestDisabled) {
    return [mockTestsDisabledLine];
  }
  const [firstBlocking] = blocking;
  if (firstBlocking === undefined) {
    return [];
  }
  return [renderSkipLine(`${firstBlocking.wireName} is ${firstBlocking.reason}`)];
};

/**
 * The opening of a test that calls the mock: the base URL, overridable through `TEST_API_BASE_URL`, the
 * mock check that skips under `SKIP_MOCK_TESTS`, and a client on that URL with the test credentials
 * (O:stop_test.go:17-27@f279718, the same in K, H and A).
 *
 * @param clientConstructor - the client's constructor, qualified, for example `acme.NewClient`.
 * @param optionArguments - the credential options, each a whole argument with its comma.
 * @returns the lines.
 */
export const renderMockClientLines = (
  clientConstructor: string,
  optionArguments: readonly string[],
): string[] => [
  `\tbaseURL := "${defaultMockBaseUrl}"`,
  '\tif envURL, ok := os.LookupEnv("TEST_API_BASE_URL"); ok {',
  '\t\tbaseURL = envURL',
  '\t}',
  '\tif !testutil.CheckTestServer(t, baseURL) {',
  '\t\treturn',
  '\t}',
  `\tclient := ${clientConstructor}(`,
  '\t\toption.WithBaseURL(baseURL),',
  ...optionArguments.map((option) => `\t\t${option}`),
  '\t)',
];

/**
 * The end of an endpoint test: a failed call logs the request it sent, then fails the test
 * (O:stop_test.go:29-35@f279718, the same in K, H and A).
 *
 * @param packageName - the SDK's root package.
 * @returns the lines.
 */
export const renderEndpointErrorLines = (packageName: string): string[] => [
  '\tif err != nil {',
  `\t\tvar apierr *${packageName}.Error`,
  '\t\tif errors.As(err, &apierr) {',
  '\t\t\tt.Log(string(apierr.DumpRequest(true)))',
  '\t\t}',
  '\t\tt.Fatalf("err should be nil: %s", err.Error())',
  '\t}',
];

/**
 * The imports every test that calls the mock needs, besides `errors` for an endpoint test.
 *
 * @param modulePath - the SDK's module path.
 * @returns the paths.
 */
export const listMockTestImports = (modulePath: string): string[] => [
  'context',
  'os',
  'testing',
  modulePath,
  `${modulePath}/internal/testutil`,
  `${modulePath}/option`,
];

/**
 * The catalogued code of a generated test or test file the Go writer leaves out (`Test/NotWritten`,
 * Note, F35; M5b task 466, name to confirm): `client_test.go` or `usage_test.go` whose README example
 * is not set, names a method the tests cannot call, or gives a path argument no text; the two
 * streaming client tests of a streaming SDK; and an endpoint test whose path argument has no value.
 * Each is located at its config key or its method's spec node.
 */
export const testNotWrittenCode = 'Test/NotWritten';
