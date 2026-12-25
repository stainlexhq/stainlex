import type { IClientOptionModel } from '@stainlex/sdk-model';

/** The global flag of one client option. */
export interface ICliClientFlag {
  /** The flag's name, without its dashes, unique among the root command's flags. */
  flagName: string;
  /** The option it sets. */
  option: IClientOptionModel;
}
