/** The job a `bin/publish-npm` run stands for: what it releases, and the variables GitHub Actions gives it. */
export interface IPublishScriptJob {
  /** A released SDK's files, which replace the scratch SDK's `package.json` and script; absent to publish its own. */
  readonly sdkTree?: string;
  /** The job's variables: its credentials and its repository; absent for a token alone. */
  readonly variables?: Readonly<Record<string, string>>;
}
