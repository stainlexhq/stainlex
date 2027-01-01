import { DomainException } from '@stainlex/diagnostics';
import type { IAccountPage } from '@stainlex/status-server';

/** Raised when a Statuspage account has several pages, and the command does not say which one it is (F50, design appendix §C). */
export class StatuspagePageUnclearException extends DomainException {
  readonly code = 'statuspagePageUnclear';

  readonly exitCode = 2;

  /** @param pages - the pages of the account. */
  constructor(pages: readonly IAccountPage[]) {
    const lines = pages.map(
      ({ id, name, url }) =>
        `  --page ${id}  ${[name, url ?? ''].filter((text) => text !== '').join(', ')}`,
    );
    super(
      ['The Statuspage account has several pages. Name the one to import:', ...lines].join('\n'),
    );
  }
}
