import { DomainException } from '@stainlex/diagnostics';

/**
 * Raised when Astro's dev server ends while `stainlex docs` still runs (M20 task 1555): it could not start,
 * or it crashed.
 *
 * @remarks
 * Exit `1`. What it printed was already shown.
 */
export class DocsServerStoppedException extends DomainException {
  readonly code = 'docsServerStopped';

  readonly exitCode = 1;

  constructor() {
    super(
      'The dev server of the docs site stopped. Fix what it printed above, and run `stainlex docs` again.',
    );
  }
}
