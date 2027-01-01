import type { IPropertyModel } from '@stainlex/sdk-model';

import type { IGoParamsField } from './i-go-params-field.js';

/** A field of a params form or of an inline object, with the value its spec gives as an example. */
export interface IGoExampledField extends IGoParamsField, Pick<IPropertyModel, 'example'> {}
