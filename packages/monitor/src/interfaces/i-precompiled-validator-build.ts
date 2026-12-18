/**
 * What `PrecompiledValidatorBuilderService.build` emits (F48, M16 appendix §B.3).
 */
export interface IPrecompiledValidatorBuild {
  /**
   * The `createPrecompiledValidators(helpers)` function declaration: Ajv's standalone code for every validator, each
   * family in its own scope, with every Ajv runtime helper read from `helpers`. It holds no `require`, `eval` or
   * `new Function`.
   */
  factorySource: string;
  /** The validators it builds: the three document validators and each response schema that compiled. */
  validatorCount: number;
}
