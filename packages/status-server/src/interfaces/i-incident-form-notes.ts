import type { IWindowQuestion } from '@stainlex/status';

/** What a form about an incident says about the values in it (F50, look guide §6 and §8.1). */
export interface IIncidentFormNotes {
  /** What is wrong, by the name of the field. */
  errors: ReadonlyMap<string, string>;
  /** The question about a date with two readings; `null` when there is none. */
  question: IWindowQuestion | null;
  /** How the typed times were read; empty when nothing was typed. The form sends it back. */
  readBack: string;
  /** Whether the person still has to say that the times were read right. */
  isTimeAsked: boolean;
}
