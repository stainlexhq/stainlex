/**
 * The change log's words for what the team does to a subscriber (F50, design part 1 §4.2). What people do about their own
 * subscription is not logged.
 */
export const subscriberActions = {
  /** An owner, a key or a command on the server deleted somebody. */
  delete: 'delete',
  /** An owner had status updates sent again to an address that refused one. */
  putBack: 'putBack',
} as const;
