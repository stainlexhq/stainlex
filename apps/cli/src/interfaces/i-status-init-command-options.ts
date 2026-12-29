/** The flags of `stainlex status init`, as commander parses them (F50, design appendix §C). */
export interface IStatusInitCommandOptions {
  /** `--page`: the host name of the page. */
  page?: string;
  /** `--admin`: the host name of the admin. */
  admin?: string;
  /** `--store`: the public store. */
  store: string;
}
