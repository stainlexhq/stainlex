import type { IStainlexKeySet } from '../interfaces/i-stainlex-key-set.js';

/**
 * The Go target's one stainlex-only key (F23): the opt-out of the edition switch `goDefaultRequestTimeout`, which
 * only the stainlex-defined Go edition turns on (F3, F20 acceptance 4).
 */
export const goStainlexKeySet: IStainlexKeySet = {
  feature: 'F23',
  keys: [
    {
      keyPattern: 'targets.go.options.default_request_timeout',
      schema: {
        type: 'boolean',
        description:
          'false leaves requests without a default timeout. true gives them client_settings.default_timeout, else 60 seconds; the edition go.2027-01-01 makes that the default.',
      },
      isHonoured: true,
    },
  ],
};
