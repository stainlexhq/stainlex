/** One package of an npm lockfile. */
export interface INpmLockfilePackage {
  /** Its exact version; absent for a link. */
  readonly version?: string;
  /** Whether the install goes on without it, as with a package for another platform. */
  readonly optional?: boolean;
  /** Whether it is both a development and an optional dependency. */
  readonly devOptional?: boolean;
  /** What a project asks for, name to range. Its entry holds a copy of its `package.json`. */
  readonly dependencies?: Readonly<Record<string, string>>;
  /** What only its development asks for, name to range. */
  readonly devDependencies?: Readonly<Record<string, string>>;
  /** What it asks for and can do without, name to range. */
  readonly optionalDependencies?: Readonly<Record<string, string>>;
}

/** The part of npm's lockfile, and of the record in `node_modules/`, that says what is installed. */
export interface INpmLockfile {
  /** The packages by folder, such as `node_modules/astro`; `''` is the project itself, and `docs` a folder of its workspace. Absent before npm 7. */
  readonly packages?: Readonly<Record<string, INpmLockfilePackage>>;
}
