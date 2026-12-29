/** Which incident the signal of a component belongs to (F50, appendix §A, column `signal.incidentId`). */
export interface ISignalLink {
  /** The component. */
  componentId: string;
  /** The incident. */
  incidentId: string;
}
