import { type Schema, Validator } from '@cfworker/json-schema';
import type { jsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/types.js';

/** Checks the inputs of tools. The validator that Node uses writes code as it runs, which a Worker may not. */
export const inputValidator: jsonSchemaValidator = {
  getValidator: <Value>(schema: object) => {
    const validator = new Validator(schema as Schema, '2020-12');
    return (input: unknown) => {
      const { valid, errors } = validator.validate(input);
      return valid ?
          { valid: true, data: input as Value, errorMessage: undefined }
        : {
            valid: false,
            data: undefined,
            // The last ones are the closest to the value that does not fit.
            errorMessage: errors
              .slice(-3)
              .map(({ instanceLocation, error }) => `${instanceLocation}: ${error}`)
              .join('; '),
          };
    };
  },
};
