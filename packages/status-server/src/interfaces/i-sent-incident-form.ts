import type { IIncidentValues } from './i-incident-values.js';

/** A form about an incident as it came back (F50, design part 1 §4.2). */
export interface ISentIncidentForm {
  /** What the person left in the fields. */
  values: IIncidentValues;
  /**
   * What the fields held when the person got the form. What differs is what the person wants changed; the rest stays as it
   * is, whatever it is by now.
   */
  seen: IIncidentValues;
  /** The last reading of the typed times the form showed; empty when it showed none. */
  readBack: string;
}
