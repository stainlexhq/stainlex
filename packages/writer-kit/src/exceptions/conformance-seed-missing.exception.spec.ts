import { DomainException } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { ConformanceSeedMissingException } from './conformance-seed-missing.exception.js';

describe('ConformanceSeedMissingException', () => {
  it('is a usage failure that exits 2 and says a run without --offline installs the environment', () => {
    const exception = new ConformanceSeedMissingException('python');

    expect(exception).toBeInstanceOf(DomainException);
    expect(exception.exitCode).toBe(2);
    expect(exception.code).toBe('conformanceSeedMissing');
    expect(exception.name).toBe('ConformanceSeedMissingException');
    expect(exception.message).toBe(
      'python conformance needs its environment in the cache, and --offline installs nothing; run it once without --offline. See docs/cli/commands/conformance.md.',
    );
  });
});
