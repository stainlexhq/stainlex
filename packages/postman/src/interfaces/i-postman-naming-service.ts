import type { ICasingModel } from '@stainlex/sdk-model';

/**
 * The part of the SDK's shared `ModelNamingService` the collection's auth reads: the casing of a client option's and
 * a security scheme's name, so a Postman variable is named as the SDK names the option.
 */
export interface IPostmanNamingService {
  /**
   * Cases a name as the SDK's classes are cased.
   *
   * @param name - the name.
   * @param casing - the model's casing rules.
   * @returns the name in PascalCase.
   */
  toPascalCase(name: string, casing: ICasingModel): string;
  /**
   * Cases a name as the SDK's properties are cased.
   *
   * @param name - the name.
   * @param casing - the model's casing rules.
   * @returns the name in camelCase.
   */
  toCamelCase(name: string, casing: ICasingModel): string;
}
