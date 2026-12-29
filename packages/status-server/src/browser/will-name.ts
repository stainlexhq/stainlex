/**
 * Names the sentence that says what will happen to new downtime.
 *
 * @param isStarting - whether it starts by itself.
 * @param isEnding - whether it ends by itself.
 * @returns the name of the sentence, such as `on off`.
 */
export function toWillName(isStarting: boolean, isEnding: boolean): string {
  return [isStarting, isEnding].map((isOn) => (isOn ? 'on' : 'off')).join(' ');
}
