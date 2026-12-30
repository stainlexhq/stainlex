/** What follows from the one colour of a team in one theme (F50, task 1798). Every colour is `#rrggbb`. */
export interface IBrandColours {
  /** Links, ticks and the focus ring: the team's colour, or its nearest shade in which a link can be read on this theme. */
  accent: string;
  /** The primary button: the team's very colour, unless no text could be read on it. */
  button: string;
  /** The button under a mouse. */
  buttonHover: string;
  /** The edge of the button: the button's own colour, or the accent where the button is hard to see on the page. */
  buttonLine: string;
  /** The text on the button. */
  onButton: string;
}
