/** Something in a restored database that the public page no longer shows (F50, design part 3 §16.2). */
export interface IVanishedThing {
  /** Its id. */
  id: string;
  /** Its name. */
  name: string;
}

/** An incident or a planned downtime that the public page no longer shows. */
export interface IVanishedEvent extends IVanishedThing {
  /** Whether it is planned downtime. */
  isDowntime: boolean;
}

/** What an owner has to decide before a restored page is published. */
export interface IRestoreFindings {
  /** Public incidents and planned downtime that somebody has perhaps deleted since the backup. */
  incidents: readonly IVanishedEvent[];
  /** Components that somebody has perhaps archived since. */
  components: readonly IVanishedThing[];
  /** How many old pages of incidents the store has that this database knows nothing of. Publishing deletes them. */
  unknownPageCount: number;
}
