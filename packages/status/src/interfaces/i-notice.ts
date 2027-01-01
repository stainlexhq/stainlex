import type { DeliveryState } from '../enums/delivery-state.enum.js';
import type { NoticeKind } from '../enums/notice-kind.enum.js';
import type { NoticeSubjectKind } from '../enums/notice-subject-kind.enum.js';

/** How many people a notice reached, by what became of it (F50, column `countsJson`). A state that nobody is in is left out. */
export type NoticeCounts = Readonly<Partial<Record<DeliveryState, number>>>;

/** One thing to tell people, written in the same batch as its cause (F50, design part 2 §10.2, appendix §A, table `notice`). */
export interface INotice {
  /** Its id. */
  id: string;
  /** What it is about. */
  subjectKind: NoticeSubjectKind;
  /** The id of that. The database does not know the link, so whoever deletes the subject deletes its notices. */
  subjectId: string;
  /** What it says. */
  kind: NoticeKind;
  /** What makes it one of its kind: the update's id, a reminder's own due time, or the change's id. */
  occasion: string;
  /** Whether a person started it. What the clock or the monitor started waits for the catch-up. */
  isByPerson: boolean;
  /**
   * What is needed besides the subject, as JSON. For an update that is `{ revision, componentIds }`: the page revision that shows
   * it, and the incident's components with it. `toldComponentIds` is there when it goes out once more for components that joined:
   * those it was for before. `isOvertaken` says that a newer update took its place. It never holds an address, since it outlives the subscriber.
   */
  detailJson: string;
  /** When its cause was saved, in milliseconds since 1970. Its deliveries go 30 days later. */
  createdAt: number;
  /** When its deliveries were made; `null` before. */
  fannedOutAt: number | null;
  /** When the last of them was over; `null` before. */
  finishedAt: number | null;
  /** What became of them, for the time after they are deleted; `null` until they were counted. */
  counts: NoticeCounts | null;
}
