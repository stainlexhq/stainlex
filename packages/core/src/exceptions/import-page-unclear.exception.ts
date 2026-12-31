import { DomainException } from '@stainlex/diagnostics';
import { type IAccountPage, type ImportSource, importSourceNames } from '@stainlex/status-server';

/** Raised when an account has several pages, and the command does not say which one it is (F50, design appendix §C). */
export class ImportPageUnclearException extends DomainException {
  readonly code: string;

  readonly exitCode = 2;

  /**
   * @param source - the service.
   * @param pages - the pages of the account.
   */
  constructor(source: ImportSource, pages: readonly IAccountPage[]) {
    const lines = pages.map(
      ({ id, name, url }) =>
        `  --page ${id}  ${[name, url ?? ''].filter((text) => text !== '').join(', ')}`,
    );
    const lead = `The ${importSourceNames[source]} account has several pages. Name the one to import:`;
    super([lead, ...lines].join('\n'));
    this.code = `${source}PageUnclear`;
  }
}
