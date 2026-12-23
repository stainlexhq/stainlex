import type { ISeedCommand, IPostmanSeedPlan } from './interfaces/seed-plan.interface.ts';

/** Plans the seed without running it. */
export function planPostmanSeed(repositoryRoot: string, pinnedDirectory?: string): IPostmanSeedPlan;

/** Installs the pinned converter into `.cache/postman-converter/`, writes the marker last and returns the key. */
export function seedPostman(
  repositoryRoot: string,
  runInstall?: (step: ISeedCommand) => void,
  pinnedDirectory?: string,
): string;
