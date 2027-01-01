import type { ISkippedTestRule } from '../interfaces/i-skipped-test-rule.js';

/**
 * The skips `ParityRunnerService.recordSkippedTests` switches on, per target (F46, T3).
 *
 * @remarks
 * - Go: the one line every mock test of hypeman-go opens with (H:instance_test.go:18@8dd4897). Any
 *   other skip says something else and stays.
 * - TypeScript: jest's own `test.skip`, in the endpoint tests alone. How Stainless marks the reason is
 *   not recorded in the wiki, so every skip there is switched on; a test that then fails on both SDKs
 *   is listed in `failingOnBaseline`.
 */
export const skippedTestRules: readonly ISkippedTestRule[] = [
  {
    target: 'go',
    filePattern: /_test\.go$/,
    skipPattern: /^\tt\.Skip\("Mock server tests are disabled"\)\r?\n/gm,
    replacement: '',
  },
  {
    target: 'typescript',
    filePattern: /^tests\/api-resources\/.*\.test\.ts$/,
    skipPattern: /^([ \t]*)test\.skip\(/gm,
    replacement: '$1test(',
  },
];
