/** A component as the messages to the team need it (F50, design part 2 §6.5 and §6.6). */
export interface INoticeComponent {
  /** The component. */
  id: string;
  /** Its name. */
  name: string;
  /** Whether somebody has switched it to automatic. */
  isAutomatic: boolean;
  /** Whether it has used up its incidents of the day. */
  isLimited: boolean;
}
