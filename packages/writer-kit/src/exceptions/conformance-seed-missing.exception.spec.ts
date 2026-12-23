import { DomainException } from '@stainlex/diagnostics';
import { describe, expect, it } from 'vitest';

import { ConformanceSeedMissingException } from './conformance-seed-missing.exception.js';

describe('ConformanceSeedMissingException', () => {
  it('is a usage failure that exits 2 and says the target runs from a source checkout', () => {
    const exception = new ConformanceSeedMissingException('Python');

    expect(exception).toBeInstanceOf(DomainException);
    expect(exception.exitCode).toBe(2);
    expect(exception.code).toBe('conformanceSeedMissing');
    expect(exception.name).toBe('ConformanceSeedMissingException');
    expect(exception.message).toBe(
      'Python conformance runs from a stainlex source checkout, not from the installed package. See docs/cli/commands/conformance.md.',
    );
  });
});
