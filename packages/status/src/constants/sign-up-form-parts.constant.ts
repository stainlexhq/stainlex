/**
 * What the sign-up form of the public page and the server that takes it have in common (F50, design part 2 §10.1). A page
 * can be older than the server, since a CDN keeps it, so a name never changes; a new one may be missing from what is sent.
 */
export const signUpFormParts = {
  /** The path that takes the form, on the host of `subscriberUrl`. */
  path: '/subscribe',
  /** The field with the address. */
  addressField: 'email',
  /** The field that says how much the person wants: {@link wholePage} or {@link someComponents}. */
  scopeField: 'what',
  wholePage: 'all',
  someComponents: 'some',
  /** The field with the id of each component that was ticked. */
  componentField: 'part',
  /** The field that no person sees or fills, and most programs do. No browser knows a value for this name. */
  trapField: 'topic',
  /** The id of the message on the page that the server sends a browser without a script back to. */
  sentAnchor: 'check-mail',
} as const;
