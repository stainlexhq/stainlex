/** One package of an npm lockfile. */
export interface INpmLockfilePackage {
  /** Its exact version; absent for a link. */
  readonly version?: string;
  /** Whether the install goes on without it, as with a package for another platform. */
  readonly optional?: boolean;
  /** Whether it is both a development and an optional dependency. */
  readonly devOptional?: boolean;
}

/** The part of npm's lockfile, and of the record in `node_modules/`, that says what is installed. */
export interface INpmLockfile {
  /** The packages by folder, such as `node_modules/astro`; `''` is the site itself. Absent before npm 7. */
  readonly packages?: Readonly<Record<string, INpmLockfilePackage>>;
}
