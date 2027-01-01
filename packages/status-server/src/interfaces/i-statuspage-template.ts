import type { IStatuspageComponent } from './i-statuspage-component.js';

/** A template: `IncidentTemplate` of the [REST API reference](https://developer.statuspage.io/) (raw 18). */
export interface IStatuspageTemplate {
  id: string;
  name: string;
  title: string;
  body: string;
  /** The folder it is in, whose name cannot be read. */
  group_id: string | null;
  /** `null` when the template does not set a state, as for the next two. */
  update_status: string | null;
  should_tweet: boolean | null;
  should_send_notifications: boolean | null;
  components: IStatuspageComponent[];
}
