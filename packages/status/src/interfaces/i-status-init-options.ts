/** What the person typed after `status init` (F50, design appendix §C). */
export interface IStatusInitOptions {
  /** `--page`: the host name of the page; `null` when it was left out. */
  page: string | null;
  /** `--admin`: the host name of the admin; `null` when it was left out. */
  admin: string | null;
  /** `--store`: the public store. */
  store: string;
}
