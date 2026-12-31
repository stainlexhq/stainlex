/** Something in a restored database that an owner should look at, such as what the public page no longer shows (F50, design part 3 §16.2). */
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

/** A change that was made in an old copy of the database, before it was restored. */
export interface IOwnChange {
  /** Its id in the change log. */
  id: string;
  /** What somebody wrote, without what the public page says too; empty for a change without a text. */
  texts: readonly string[];
}

/** What an owner has to decide before a restored page is published. */
export interface IRestoreFindings {
  /** Incidents and planned downtime that are not on the page: somebody has perhaps deleted them since, or wrote them in an old copy. */
  incidents: readonly IVanishedEvent[];
  /** Groups of components of which the same is so. */
  groups: readonly IVanishedThing[];
  /** Components of which the same is so. */
  components: readonly IVanishedThing[];
  /** Lines of the list of other status pages of which the same is so. */
  linkedPages: readonly IVanishedThing[];
  /** How many old pages of incidents the store has that this database knows nothing of. Publishing deletes them. */
  unknownPageCount: number;
  /** What was changed in an old copy and is not on the page, which wins. The change log has all of it. Nothing waits for it. */
  ownChanges: readonly IOwnChange[];
  /** Planned downtime that is not over and came back from the page, with its messages off. Nothing waits for it. */
  silentDowntimes: readonly IVanishedThing[];
  /** Components whose outages since the backup could not all be taken back from the page. Nothing waits for it. */
  lostRecords: readonly IVanishedThing[];
}
