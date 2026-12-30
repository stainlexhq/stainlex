import type { ITemplate } from './i-template.js';

/** What a form starts with when a person picks a template (F50, SP-40, SP-64). */
export type ITemplateFilling = Pick<
  ITemplate,
  'title' | 'body' | 'state' | 'componentIds' | 'isTold'
>;
