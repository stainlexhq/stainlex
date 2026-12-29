/** Why a text of the team's own cannot be on the page (F50, D263). */
export enum CustomTextFault {
  /** It is longer than `customTextLimits` allows. */
  tooLong = 'tooLong',
  /** A stylesheet has a tag of HTML in it, most often the `<style>` around it. */
  tagInCss = 'tagInCss',
  /** It loads a file from another host, which the page's policy stops. */
  otherHost = 'otherHost',
  /** A script. */
  script = 'script',
  /** An attribute that runs a script, such as `onclick`. */
  eventAttribute = 'eventAttribute',
  /** The address of a link that opens no page, such as one that begins with `javascript:`. */
  unsafeAddress = 'unsafeAddress',
  /** A tag that shows another page inside this one. */
  frame = 'frame',
  /** A tag of a form. */
  form = 'form',
  /** A style inside the HTML, which the page's policy stops. */
  style = 'style',
  /** A tag that is not on the list. */
  unknownTag = 'unknownTag',
  /** An attribute that is not on the list. */
  unknownAttribute = 'unknownAttribute',
  /** An id that the page uses itself. */
  takenId = 'takenId',
  /** A tag that is never closed, or not before the one around it. */
  openTag = 'openTag',
  /** The end of a tag that is not open. */
  strayEnd = 'strayEnd',
  /** It is not finished, or no HTML. */
  unreadable = 'unreadable',
}
