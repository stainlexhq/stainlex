import type { SchemaObject } from 'ajv';

import { either, flag, group, text, textList } from './schema-fragments.constant.js';

/*
 * The schema fragments every target in `targets` shares (F2): the common keys and the publish keys.
 */

/**
 * The output formats a CLI command can print: the choice of `targets.cli.default_*_format` and of a
 * method's `cli.format`, which reuses it so `jsonl` is accepted on both (task 705, M10 U-9).
 */
export const outputFormats = ['auto', 'explore', 'json', 'jsonl', 'pretty', 'raw', 'yaml'] as const;
/** One output format a CLI command can print, as `stainless.yml` spells it. */
export type CliOutputFormatName = (typeof outputFormats)[number];
/** The `environment` key of a publish target. */
export const environmentKey = text('The GitHub environment the publish workflow runs in.');

const releaseAssets: SchemaObject = {
  type: 'array',
  items: either(['string', 'object'], 'A repo path, or a name and path.', {
    properties: {
      name: text('The display name of the asset.'),
      path: text('The path from the repo root.'),
    },
  }),
  description: 'Extra files attached to each GitHub Release.',
};

/** The publish keys every target accepts, merged into each target's own `publish`. */
const sharedPublish: SchemaObject = {
  github: group('GitHub Release publishing.', { release_assets: releaseAssets }),
  release: group('Release automation of the repo.', {
    branch: text('The branch that release-please targets.'),
    prerelease: flag('Whether GitHub Releases are marked as pre-releases.'),
  }),
};

/**
 * Builds a target's `publish` group: the keys every target accepts, plus its own.
 *
 * @param own - the target's own publish keys.
 * @returns the group.
 */
export const publish = (own: SchemaObject = {}): SchemaObject =>
  group('Where and how the SDK is published.', { ...sharedPublish, ...own });

const sharedTargetProperties: SchemaObject = {
  edition: text('The target edition, <language>.YYYY-MM-DD; independent of the top-level one.'),
  production_repo: either(
    ['string', 'null'],
    'The customer repo to publish from, org/repo[#branch].',
  ),
  readme_title: text('The README heading, in the form "<Title> API Library".'),
  screencast: text('A demo video URL for the README: .mp4, .webm or .mov, under 10 MB.'),
  skip: flag('Turns generation off for this target.'),
  keep_files: textList('Repo paths that generation must never delete.'),
  publish: publish(),
};

/**
 * Builds a target's group: the keys every target accepts, plus its own.
 *
 * @param description - the target's description.
 * @param properties - its own keys.
 * @returns the group.
 */
export const target = (description: string, properties: SchemaObject): SchemaObject =>
  group(description, { ...sharedTargetProperties, ...properties });

/**
 * Builds one publish destination: a flag, or an object of its settings.
 *
 * @param types - the JSON types the destination accepts.
 * @param description - the destination's description.
 * @param properties - its settings when it is an object.
 * @returns the schema.
 */
export const publishOption = (
  types: readonly string[],
  description: string,
  properties: SchemaObject,
): SchemaObject => either(types, description, { properties });
