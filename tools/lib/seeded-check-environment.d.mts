/** The variables that make `build`'s Python and Go checks run offline on the seeded caches. */
export function resolveSeededCheckEnvironment(
  repositoryRoot: string,
): Readonly<Record<string, string>>;
