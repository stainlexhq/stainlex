import type { IDocumentValidator } from '@stainlex/monitor';
import { type ISiteModel, siteModelSchema } from '@stainlex/status';
import { Ajv } from 'ajv';

/**
 * Compiles the schema of the public model, which `@stainlex/status` cannot do itself, since Workers forbid the `new Function`
 * that Ajv compiles with (F50, appendix §F).
 *
 * @returns the check of a `site.json`.
 */
export function compileSiteModelSchema(): IDocumentValidator<ISiteModel> {
  return new Ajv().compile<ISiteModel>(siteModelSchema);
}
