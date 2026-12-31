/**
 * What a row of `importedRow` is about (F50, appendix §A): its `kind`. `externalId` is the id in the old page, which the row has here too.
 *
 * @remarks
 * A component has three rows, because three screens change it: whoever puts the components in order has said nothing of their
 * names, and one that was renamed here must still show an outage.
 */
export enum ImportedRowKind {
  /** One setting of the page; `externalId` is its name. */
  page = 'page',
  /** The texts of a group. */
  componentGroup = 'componentGroup',
  /** The place of a group. */
  componentGroupPlace = 'componentGroupPlace',
  /** The texts, the first day and the switches of a component. */
  component = 'component',
  /** The group and the place of a component. */
  componentPlace = 'componentPlace',
  /** The status a component has by itself. */
  componentStatus = 'componentStatus',
  /** The downtime of one day. It has no rows: `componentDay` itself says whether an import wrote it. */
  componentDay = 'componentDay',
  /** An incident or a planned downtime, with its updates and its postmortem. */
  incident = 'incident',
  /** A component whose record is to be worked out again from its claims. The row goes once that is done. */
  staleRecord = 'staleRecord',
  /** A template. */
  template = 'template',
  /** What somebody is subscribed to; `externalId` is their id at Statuspage. Its hash is made without the address. */
  subscriber = 'subscriber',
  /**
   * Somebody who is still to be asked whether they want status updates. `externalId` is the subscriber, `writtenHash` the keyed
   * hash of the address, which `status export` leaves out.
   */
  waitingQuestion = 'waitingQuestion',
  /** The same once they were asked. It stays when the subscriber goes, so that no later import asks a second time. */
  askedQuestion = 'askedQuestion',
}
