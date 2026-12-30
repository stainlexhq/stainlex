/** How the status page's email goes out (F50, design part 2 §10.2). */
export const mailRules = {
  /** How many messages are on their way at once, each over a kept-open connection. So many can go twice after a crash. */
  connectionCount: 5,
  /**
   * How long one attempt to send may take, connecting included. A mailer ends it then, so that nothing of it goes out later:
   * whoever claims the message after that sends it alone.
   */
  sendLimitMs: 60_000,
} as const;
