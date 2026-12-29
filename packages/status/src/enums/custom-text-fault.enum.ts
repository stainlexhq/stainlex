/** Why a text of the team's own cannot be on the page (F50, D263). */
export enum CustomTextFault {
  /** It is longer than `customTextLimits` allows. */
  tooLong = 'tooLong',
  /** A stylesheet has a tag of HTML in it, most often the `<style>` around it. */
  tagInCss = 'tagInCss',
  /** It loads a file from another host, which the page's policy stops. */
  otherHost = 'otherHost',
}
