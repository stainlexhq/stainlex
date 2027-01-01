import type { ITemplateFields } from '@stainlex/status';

/** The fields of a template as its form has them: everything a person sets, and no more (F50, SP-40, SP-64). */
export type ITemplateDetails = Omit<ITemplateFields, 'isTold'>;
