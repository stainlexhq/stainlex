import type { IStainlessConfig } from '@stainlex/config';

import { ArrayFormat } from '../enums/array-format.enum.js';
import type { IMultipartSettingsModel } from '../interfaces/i-multipart-settings-model.js';

/**
 * Reads `multipart_settings` (F15 contracts 3 and 4, M2-Q21, M2-Q44): its `array_format`, else `brackets`, TypeScript's
 * documented default.
 *
 * @param config - the validated config.
 * @returns the settings.
 */
export const readMultipartSettings = (config: IStainlessConfig): IMultipartSettingsModel => {
  const configured = config.multipart_settings?.array_format;
  return {
    arrayFormat:
      Object.values(ArrayFormat).find((format) => format === configured) ?? ArrayFormat.brackets,
  };
};
