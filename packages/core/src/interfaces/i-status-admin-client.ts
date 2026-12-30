import type { IDocumentValidator, IHttpRequester, ITimer } from '@stainlex/monitor';
import type { ISiteModel } from '@stainlex/status';

/** Which admin a command talks to (F50, design appendix §C). */
export interface IStatusAdminRequest {
  /** `--admin`, or `adminUrl` of `status.yml`. */
  adminAddress: string;
  /** What the person typed after `stainlex`, for the line that a newer version must be run with. */
  commandArguments: readonly string[];
  /** Ends the waiting: the first SIGINT or SIGTERM. */
  signal: AbortSignal;
}

/** One change of the page, as the API takes it (F50, design appendix §D). */
export interface IStatusAdminCall {
  /** The HTTP method. */
  method: 'POST' | 'PATCH' | 'DELETE';
  /** The path after the page, such as `/incidents`. */
  path: string;
  /** The body; `null` for a call that needs none. */
  body: object | null;
}

/** The page as the admin has it now. */
export interface IStatusAdminPage {
  /** The page's id, for the calls that follow. */
  pageId: string;
  /** The public model. */
  model: ISiteModel;
}

/** What the client of the admin is built from. */
export interface IStatusAdminClientParts {
  /** Makes the calls. */
  httpRequester: IHttpRequester;
  /** Waits between two tries. */
  timer: ITimer;
  /** The compiled `siteModelSchema`. */
  isSiteModel: IDocumentValidator<ISiteModel>;
  /** The API key, which only the header of a call may hold. */
  apiKey: string;
}
