import type { ISchemaStep } from '../interfaces/i-schema-step.js';
import { schemaStep1 } from './schema-step-1.constant.js';
import { schemaStep2 } from './schema-step-2.constant.js';
import { schemaStep3 } from './schema-step-3.constant.js';
import { schemaStep4 } from './schema-step-4.constant.js';

/** Every schema step of the status database, in order (F50, design part 3 §16.3). A new step goes at the end. */
export const schemaSteps: readonly ISchemaStep[] = [
  schemaStep1,
  schemaStep2,
  schemaStep3,
  schemaStep4,
];
