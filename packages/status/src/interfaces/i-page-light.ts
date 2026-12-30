/** A light that lies over the background of the page. */
export interface IPageLight {
  /** Its colour, `#rrggbb`. */
  colour: string;
  /** How much of it there is where it is strongest, from 0 to 1. */
  alpha: number;
}
