/**
 * The change log's words for what the team does to a subscriber (F50, design part 1 §4.2). What people do about their own
 * subscription is not logged.
 */
export const subscriberActions = {
  /** A key of the API added somebody, who is asked to confirm. */
  invite: 'invite',
  /** A key of the API changed what somebody hears of. */
  changeScope: 'changeScope',
  /** An owner, a key or a command on the server deleted somebody. */
  delete: 'delete',
  /** An owner had status updates sent again to an address that refused one. */
  putBack: 'putBack',
  /** An owner or a command on the server downloaded everybody. */
  export: 'export',
  /** An import brought people over: from Statuspage, or a list that a command on the server read. */
  import: 'import',
} as const;
