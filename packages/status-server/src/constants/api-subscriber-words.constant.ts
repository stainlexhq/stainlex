/** What the API says when it does not do something with a subscriber (F50, task 1795). None of it has an address. */
export const apiSubscriberWords = {
  mailOff:
    'Nothing was saved, because no status updates go out by email yet. An owner sends the test email in the admin, under Subscribers.',
  noPage: 'There is no status page yet.',
  askedBefore:
    'Nothing was saved, because this address was asked to confirm a short while ago. It gets one such email in 10 minutes and three in 24 hours.',
  tooMany: (count: number): string =>
    `Nothing was saved, because the API asked ${String(count)} people within an hour to confirm. Send it again after the seconds in Retry-After.`,
  present: (id: string): string =>
    `Nothing was saved, because this address is subscribed already, with the id ${id}.`,
  left: 'Nothing was saved, because this person has left or was deleted. Only they can sign up again, on the status page.',
  onlyEmail:
    'Nothing was saved, because only email subscribers can be added yet. Send `email` in `subscriber`.',
  notAnAddress:
    'Nothing was saved, because `email` must be an email address, such as ada@example.com.',
  noComponents:
    'Nothing was saved, because `component_ids` must have at least one id. Leave it out for everything on the page.',
  unknownComponents:
    'Nothing was saved, because `component_ids` names a component that is not on the page.',
  wrongChoice: (name: string, choices: readonly string[]): string =>
    `\`${name}\` must be one of ${choices.join(', ')}.`,
  /** Stands where the words will be that the person agrees to. */
  unconfirmed: 'Not confirmed yet.',
} as const;
