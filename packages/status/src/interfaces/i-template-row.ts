import type { ITemplate } from './i-template.js';

/** A row of the table `template`, as the database gives it. */
export interface ITemplateRow extends Omit<ITemplate, 'componentIds' | 'isTold'> {
  /** The ids of its components, as a JSON list. */
  componentIdsJson: string;
  /** `1` when the people who follow the page are told by default. */
  isTold: number;
}
