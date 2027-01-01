/** How a test email is known again once it has arrived. */
export interface ISentTestMail {
  /** The plain address it came from. */
  senderAddress: string;
  /** The value of its header `List-Unsubscribe`, which no other email has. */
  leaveAddress: string;
}
