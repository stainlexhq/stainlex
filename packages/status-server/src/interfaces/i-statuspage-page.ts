/** An image of a page as Statuspage gives it. The addresses are `""` when there is none. */
export interface IStatuspageImage {
  updated_at: string | null;
  size: number | null;
  /** Only of the favicon and of the picture for Twitter. */
  url?: string;
  original_url?: string;
  normal_url?: string;
  retina_url?: string;
}

/**
 * A page's settings: `Page` of the [REST API reference](https://developer.statuspage.io/) (version 1.0.0, retrieved
 * 2026-12-30), with `null` where a trial page gave it (raw 18).
 *
 * @remarks
 * What nobody has set there is `null`. That the other texts can be `null` too is UNCONFIRMED.
 */
export interface IStatuspagePage {
  id: string;
  created_at: string;
  updated_at: string;
  name: string;
  page_description: string | null;
  headline: string | null;
  branding: string;
  subdomain: string;
  domain: string | null;
  url: string | null;
  support_url: string | null;
  hidden_from_search: boolean;
  allow_page_subscribers: boolean;
  allow_incident_subscribers: boolean;
  allow_email_subscribers: boolean;
  allow_sms_subscribers: boolean;
  allow_rss_atom_feeds: boolean;
  allow_webhook_subscribers: boolean;
  notifications_from_email: string | null;
  notifications_email_footer: string | null;
  activity_score: number | null;
  twitter_username: string | null;
  viewers_must_be_team_members: boolean;
  ip_restrictions: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  /** `UTC` where the public files say `Etc/UTC`. UNCONFIRMED: that others are names of Rails, not of IANA (raw 18 §5). */
  time_zone: string;
  /** The colours have six digits and no `#`. */
  css_body_background_color: string;
  css_font_color: string;
  css_light_font_color: string;
  css_greens: string;
  css_yellows: string;
  css_oranges: string;
  css_blues: string;
  css_reds: string;
  css_border_color: string;
  css_graph_color: string;
  css_link_color: string;
  css_no_data: string;
  favicon_logo: IStatuspageImage;
  transactional_logo: IStatuspageImage;
  hero_cover: IStatuspageImage;
  email_logo: IStatuspageImage;
  twitter_logo: IStatuspageImage;
}
