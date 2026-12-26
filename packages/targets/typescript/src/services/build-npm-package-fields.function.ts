import type { ISdkModel } from '@stainlex/sdk-model';

import type { INpmPackageFields } from '../interfaces/i-npm-package-fields.js';

/**
 * Builds the fields npm reads to publish a package the TypeScript target writes: the SDK or its MCP server (F39).
 *
 * @param model - the SDK model.
 * @returns the fields, to spread into a `package.json`.
 * @remarks
 * npm publishes a new package with a scope privately unless told otherwise, which it refuses without a paid plan
 * (https://docs.npmjs.com/creating-and-publishing-scoped-public-packages, read 2026-12-26). `access` takes effect for a
 * new package only: `bin/publish-npm` keeps the level of one that npm has.
 */
export function buildNpmPackageFields(model: ISdkModel): INpmPackageFields {
  return { license: model.client.license.name, publishConfig: { access: 'public' } };
}
