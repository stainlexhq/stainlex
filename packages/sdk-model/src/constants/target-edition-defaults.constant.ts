import { type EditionService, EditionSwitch } from '@stainlex/config';

import type { ISdkModelSource } from '../interfaces/i-sdk-model-source.js';
import type { ITargetEditionDefaults } from '../interfaces/i-target-edition-defaults.js';

/**
 * Resolves what the target editions switch on by default, each switch for its own target (F3).
 *
 * @param editionService - answers whether an edition switch is on.
 * @param source - the config and its resolved editions.
 * @returns the defaults `TargetOptionModelService` applies.
 */
export const resolveTargetEditionDefaults = (
  editionService: EditionService,
  { config, editions }: Pick<ISdkModelSource, 'config' | 'editions'>,
): ITargetEditionDefaults => {
  const isSwitchOn = (editionSwitch: EditionSwitch, target: string): boolean =>
    editionService.isSwitchOn(editionSwitch, editions, config, target);
  return {
    isNullableMapItemsDefault: isSwitchOn(EditionSwitch.goNullableMapItems, 'go'),
    isGoRequestTimeoutDefault: isSwitchOn(EditionSwitch.goDefaultRequestTimeout, 'go'),
    isPythonUvDefault: isSwitchOn(EditionSwitch.pythonUv, 'python'),
    cliEdition: editions.byTarget.find(({ target }) => target === 'cli')?.edition ?? null,
  };
};
