import type { ISkippableTargetConfig, ITargetsConfig } from '@stainlex/config';

/**
 * Tells whether the `targets` section holds a block under a name.
 *
 * @param targets - the config's `targets` section.
 * @param name - a target name.
 * @returns whether it is one of the section's keys, which narrows the name to them.
 */
const isListedTarget = (targets: ITargetsConfig, name: string): name is keyof ITargetsConfig =>
  Object.hasOwn(targets, name);

/**
 * Reads one target's block from the config's `targets` section.
 *
 * @param targets - the config's `targets` section.
 * @param target - the target's name.
 * @returns its block, or `undefined` when the config does not list it.
 */
export const readTargetBlock = (
  targets: ITargetsConfig,
  target: string,
): ISkippableTargetConfig | undefined =>
  isListedTarget(targets, target) ? targets[target] : undefined;

/**
 * Tells whether the config enables a target: it lists it, without `skip: true`.
 *
 * @param targets - the config's `targets` section.
 * @param target - the target's name.
 * @returns whether a build of every target would build it.
 */
export const isTargetEnabled = (targets: ITargetsConfig, target: string): boolean =>
  isListedTarget(targets, target) && targets[target]?.skip !== true;
