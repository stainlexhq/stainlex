import { type ISdkModel, rootPackageDirectory } from '@stainlex/sdk-model';

import type { INpmPackageFields } from '../interfaces/i-npm-package-fields.js';

/**
 * Builds the fields npm reads to publish a package the TypeScript target writes: the SDK or its MCP server (F39).
 *
 * @param model - the SDK model, whose TypeScript target names the repository.
 * @param directory - the package's directory in it.
 * @returns the fields, to spread into a `package.json`.
 * @remarks
 * They come directly after `description`. A user who added a field of the same name by hand has it there, where git asks a
 * person which one stays, or further down, where it wins: a program that reads JSON takes the last of two equal names.
 *
 * npm publishes a new package with a scope privately unless told otherwise, which it refuses without a paid plan
 * (https://docs.npmjs.com/creating-and-publishing-scoped-public-packages, read 2026-12-26). `access` takes effect for a
 * new package only: `bin/publish-npm` keeps the level of one that npm has.
 *
 * With trusted publishing, `repository.url` "must exactly match your GitHub repository"
 * (https://docs.npmjs.com/trusted-publishers, read 2026-12-26). It has the form npm itself writes on a publish. When the
 * config names no repository, `bin/publish-npm` fills it in.
 */
export function buildNpmPackageFields(
  model: ISdkModel,
  directory: string = rootPackageDirectory,
): INpmPackageFields {
  const slug = model.typescriptTarget?.repositorySlug ?? null;
  const url = `git+https://github.com/${slug ?? ''}.git`;
  const subdirectory = directory === rootPackageDirectory ? {} : { directory };
  return {
    ...(slug === null ? {} : { repository: { type: 'git', url, ...subdirectory } }),
    publishConfig: { access: 'public' },
    license: model.client.license.name,
  };
}
