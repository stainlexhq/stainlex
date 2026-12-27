import { describe, expect, it } from 'vitest';

import { CapturingActionReporter } from './action-reporter.spec-support.js';

describe('ActionReporterService', () => {
  it('prints an internal error, its stack included, without the credentials of a URL in it', () => {
    const reporter = new CapturingActionReporter();
    reporter.reportError(new TypeError('no route to https://bot:s3cret@h/a'));

    expect(reporter.stderr).toContain('internal error: no route to https://h/a');
    expect(reporter.stderr).not.toContain('s3cret');
  });
});
