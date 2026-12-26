/**
 * What a declaration says of the declarations below it (F45, M20 task 1570).
 */
export interface IDeclarationChildren {
  /** Their paths. */
  children: string[];
  /** `enum` when they are values, `union` when they are variants; absent for fields. */
  childrenParentSchema?: string;
  /** The model that declares them; absent when the type is not a model. */
  modelPath?: string;
  /** The schema that declares them, when it is no model; the HTTP declarations' alone. */
  schemaPath?: string;
}
