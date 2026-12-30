import type { IApiLinkedPage } from '@stainlex/core';

/** The `--format json` document of `stainlex status hub list` (F50, hub design H3.4). */
export interface IStatusHubListJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The admin that gave it. */
  adminAddress: string;
  /** The pages of the status hub in their order, as `GET /linked-pages` of the API gives them. */
  linkedPages: readonly IApiLinkedPage[];
}

/** A page that `stainlex status hub add` has added, or would add. */
export interface IStatusHubAddition extends Pick<
  IApiLinkedPage,
  'name' | 'url' | 'group' | 'is_read' | 'status'
> {
  /** Its id; `null` with `--dry-run`. */
  id: string | null;
  /** The address that was typed. */
  address: string;
}

/** The `--format json` document of `stainlex status hub add`. */
export interface IStatusHubAddJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The admin that was asked. */
  adminAddress: string;
  /** Whether the pages are on record. With `--dry-run` they are not. */
  isRecorded: boolean;
  /** The pages that were added, or would be. */
  added: readonly IStatusHubAddition[];
  /** The addresses that were left out, because the status hub has them already. */
  alreadyListed: readonly string[];
  /** Why readers do not see the change yet; `null` when nothing is in the way. */
  publishingProblem: string | null;
}

/** The `--format json` document of `stainlex status hub remove`. */
export interface IStatusHubRemoveJsonReport {
  /** The result schema's version, `cliResultSchemaVersion`. */
  schemaVersion: number;
  /** The admin that made the change. */
  adminAddress: string;
  /** The page as it was. */
  removed: IApiLinkedPage;
  /** Why readers do not see the change yet; `null` when nothing is in the way. */
  publishingProblem: string | null;
}
