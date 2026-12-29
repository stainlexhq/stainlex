/** The words about publishing without a person, on the screen of a component (F50, design part 2 §6.6; look guide §9). */
export const automaticWords = {
  title: 'When its checks fail',
  switchLabel: 'Publish without asking',
  whenOn:
    'When this is on, a failure goes on the public page before anybody has read it, with a fixed text and the name of this component. Once the checks pass again, the incident is resolved in the same way.',
  whoTouches:
    'The team is told both times. Once somebody changes the incident, nothing more happens to it by itself.',
  limit: (count: number): string =>
    `After ${count} such incidents in one day, new failures wait as drafts until midnight.`,
  whenOff:
    'When this is off, a failure prepares a draft. Nothing is public until somebody publishes it.',
  save: 'Save',
  saveWill: 'The page does not change now. A draft that waits already goes on waiting for you.',
  isOn: 'Its incidents are published and resolved without asking.',
  isOff: 'A failure prepares a draft. Nothing is public until somebody publishes it.',
  notSaved: 'This is not saved. Look at it, then save again.',
  savedOn: 'It publishes without asking.',
  savedOnText: 'The next failure of its checks goes on the page by itself.',
  savedOff: 'It asks first.',
  savedOffText: 'The next failure of its checks prepares a draft.',
};
