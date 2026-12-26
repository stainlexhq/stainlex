import type { IParameterModel } from '@stainlex/sdk-model';

/** One argument or params field of a method, as an input of its endpoint tool (F31, M9 task 770). */
export interface IMcpToolInput {
  /** Its name in the tool's input schema. */
  inputName: string;
  /** The parameter it fills. */
  parameter: IParameterModel;
}
