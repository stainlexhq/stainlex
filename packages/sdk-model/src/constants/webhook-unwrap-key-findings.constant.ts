import type { IKeyFinding } from '../interfaces/i-key-finding.js';

/**
 * The keys a `webhook_unwrap` method ignores (F17), as their findings: a `discriminator.mapping`
 * with no `propertyName`, an endpoint key on a method that binds no endpoint, and a `document`
 * key, whose snippet is not written yet (its owner in `detail`, task 1312).
 */
export const webhookUnwrapKeyFindings = {
  unmappedDiscriminator: {
    code: 'Config/KeyNotApplicable',
    problem: 'a discriminator without propertyName discriminates nothing',
  },
  endpointKey: {
    code: 'Config/KeyNotApplicable',
    problem: 'a webhook_unwrap method binds no endpoint, so it does not apply',
  },
  document: {
    code: 'Config/NotYetHonoured',
    problem: 'a webhook_unwrap method has no documented snippet yet',
    detail: 'Owner: F17.',
  },
} satisfies Readonly<Record<string, IKeyFinding>>;
