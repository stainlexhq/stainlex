/** The time zone a person types times in and reads them in (F50, design part 2 §8.1). */
export interface IPersonZone {
  /** Its IANA name, one the runtime knows. */
  zoneId: string;
  /** Its city, such as `London`. */
  place: string;
  /** Whether it is the person's own; else it is the page's, because nothing said another one. */
  isOwn: boolean;
}
