/** What a row of `importedRow` is about (F50, appendix §A): its `kind`. */
export enum ImportedRowKind {
  /**
   * Somebody who is still to be asked whether they want status updates. `externalId` is the subscriber, `writtenHash` the keyed
   * hash of the address, which `status export` leaves out.
   */
  waitingQuestion = 'waitingQuestion',
  /** The same once they were asked. It stays when the subscriber goes, so that no later import asks a second time. */
  askedQuestion = 'askedQuestion',
}
