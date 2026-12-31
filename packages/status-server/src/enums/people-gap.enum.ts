/** Why the people of an account are not read, while everything else is (F50, the import from Instatus §5). */
export enum PeopleGap {
  /** The role of the key may not read them. */
  refused = 'refused',
  /** What came is not as this release expects it. Nobody is guessed. */
  unexpected = 'unexpected',
  /** The service failed again and again when it was asked for them, and for nothing else. */
  failing = 'failing',
}
