import type { StatusAdminClientService } from '@stainlex/core';

/** The admin a command works through (F50, design appendix §C). */
export interface IStatusAdminSession {
  /** Calls its API. */
  client: StatusAdminClientService;
  /** What names the same admin in another command: `--admin …`, `--config …`, or nothing. */
  adminArguments: readonly string[];
}
