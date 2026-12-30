/** What a publishing pass is told once (F50, design part 1 §5.1). */
export interface IPublishSettings {
  /** The page to publish. */
  pageId: string;
  /** Where readers open the page: `publicUrl` of `status.yml`. */
  publicUrl: string;
  /** Where readers sign up for emails: `subscriberUrl` of `status.yml`; without it the page has no form for that. */
  subscriberUrl?: string | undefined;
  /** The version of stainlex, for `publish.json`. */
  generator: string;
  /** Whether to leave out the team's own CSS, header and footer, for the day when a style hides the news (D263). */
  isPlain?: boolean;
}
