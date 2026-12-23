import type { IConverterOptions } from '../interfaces/i-converter-module.js';

/**
 * The `convertV2` options stainlex fixes (design §1.2), so a version bump is the only way the converter's output
 * changes. Every other option stays at the converter's default.
 */
export const postmanConverterOptions: IConverterOptions = {
  folderStrategy: 'Paths',
  requestNameSource: 'Fallback',
  parametersResolution: 'Schema',
  schemaFaker: true,
  includeAuthInfoInExample: false,
  alwaysInheritAuthentication: false,
  enableOptionalParameters: true,
  includeDeprecated: true,
  includeWebhooks: false,
};

/** The seed of the converter's faker (design §1.3, PC-7): fixed, so one document always fakes the same values. */
export const postmanFakerSeed = 0x57a1e1;

/** The deep import, from the converter's package, of the faker the converter itself requires (spike 1400). */
export const postmanConverterFakerModule = 'openapi-to-postmanv2/assets/json-schema-faker.js';
