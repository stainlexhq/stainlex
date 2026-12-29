/** Who made a change (F50, appendix §A): the values the `actorKind` column of `change` takes. */
export enum ChangeActorKind {
  /** A signed-in person. */
  member = 'member',
  /** An API key. */
  token = 'token',
  /** The monitor's checks. */
  monitor = 'monitor',
  /** A step the clock took, such as starting a downtime. */
  clock = 'clock',
  /** A change that was written without the admin and is now taken in. */
  emergency = 'emergency',
  /** An import from another status page. */
  import = 'import',
  /** A command on the host. */
  host = 'host',
}
