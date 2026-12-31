/** What becomes of one person of a list that is imported (F50, design part 3 §13). The first five are written, the others change nothing. */
export enum SubscriberArrival {
  /** They get status updates from now on. */
  added = 'added',
  /** They come over, and their address stays set aside because it refuses email. */
  setAside = 'setAside',
  /** They come over, and wait for the release that has their channel. */
  held = 'held',
  /** Nothing shows that they agreed: they are asked once by email, and get nothing else before they say yes. */
  asked = 'asked',
  /** They came with an earlier import, have changed nothing here, and get what they chose at Statuspage since. */
  refreshed = 'refreshed',
  /** They are here already, and stay as they are here. */
  known = 'known',
  /** They left here, or the team deleted them, or they are gone since an import brought them. No import brings them back. */
  left = 'left',
  /** An earlier import had them asked, and they have not said yes. */
  askedBefore = 'askedBefore',
  /** They would have to be asked, and nothing of what they chose is there to ask about. */
  nothingToAsk = 'nothingToAsk',
  /** Their address stood in the list before. */
  repeated = 'repeated',
}
