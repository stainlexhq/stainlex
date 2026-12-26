import type { IClientOptionModel } from '@stainlex/sdk-model';

/** A client option that supplies part of a credential, and so always has the variable it is read from. */
export interface ICredentialOption extends Omit<IClientOptionModel, 'environmentVariable'> {
  /** The environment variable the option is read from. */
  environmentVariable: string;
}
