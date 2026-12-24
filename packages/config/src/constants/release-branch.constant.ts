import type { ISkippableTargetConfig } from '../interfaces/i-skippable-target-config.js';
import type { ITargetsConfig } from '../interfaces/i-targets-config.js';
import { resolveProductionRepo } from './target-repository.constant.js';

/** The release branch when neither `publish.release.branch` nor `production_repo` names one (F38). */
export const defaultReleaseBranch = 'main';

/**
 * Picks a target's release branch: the branch its SDK repository releases from, which the release PR
 * merges into, `build --integrate` integrates onto before a first release, and `diff --sdk-repo`
 * baselines against when there is no `breaking-change-baseline` tag.
 *
 * @remarks
 * F38's order: `targets.<target>.publish.release.branch`, then the `#branch` of
 * `targets.<target>.production_repo` once it names a repository (`resolveProductionRepo`, R44: a value
 * that names none, or an empty `#branch`, counts as none), then `main`. The order is F38's
 * Must-do; that Stainless applies it in this order is UNCONFIRMED (no Stainless source cites it).
 * Every reader of a release branch calls this, so one config never names two release branches.
 *
 * @param targets - the config's `targets` section, if there is one.
 * @param target - the target name, for example `typescript`.
 * @param githubOrg - `organization.github_org`, which files a bare `production_repo`.
 * @returns the release branch's name.
 */
export const resolveReleaseBranch = (
  targets: ITargetsConfig | undefined,
  target: string,
  githubOrg: string | undefined,
): string => {
  const block = readTargetBlock(targets ?? {}, target);
  const configuredBranch = block.publish?.release?.branch;
  if (configuredBranch !== undefined) {
    return configuredBranch;
  }
  const [, repositoryBranch = ''] = (
    resolveProductionRepo(block.production_repo, githubOrg) ?? ''
  ).split('#');
  return repositoryBranch === '' ? defaultReleaseBranch : repositoryBranch;
};

/**
 * Reads one target's block from the `targets` section.
 *
 * @param targets - the config's `targets` section.
 * @param target - the target name.
 * @returns the block, or an empty one when the section does not list the target.
 */
const readTargetBlock = (targets: ITargetsConfig, target: string): ISkippableTargetConfig =>
  (isListedTarget(targets, target) ? targets[target] : undefined) ?? {};

/**
 * Tells whether the `targets` section holds a block under a name, narrowing the name to its keys.
 *
 * @param targets - the config's `targets` section.
 * @param name - a target name.
 * @returns whether the section lists it.
 */
const isListedTarget = (targets: ITargetsConfig, name: string): name is keyof ITargetsConfig =>
  Object.hasOwn(targets, name);
