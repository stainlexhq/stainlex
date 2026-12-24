import type { IMethodModel } from '@stainlex/sdk-model';

/**
 * One method of the SDK model with the name the user knows it by (`ShapeMemberService`).
 */
export interface INamedMethod {
  /** Its resource path and name, dot-joined (`pets.retrieve`); a client method's name alone. */
  name: string;
  /** The method. */
  method: IMethodModel;
}
