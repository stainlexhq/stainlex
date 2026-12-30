import { goTarget } from '@stainlex/target-go';
import { cliTarget } from '@stainlex/target-cli';
import { docsTarget } from '@stainlex/target-docs';
import { openApiTarget } from '@stainlex/target-openapi';
import { pythonReservedTypeNames, pythonTarget } from '@stainlex/target-python';
import { typescriptReservedTypeNames } from '@stainlex/target-typescript';
import { typescriptTarget } from '@stainlex/config';

/**
 * Each shipped target with the type names it reserves: what the SDK model depends on of the target writers, without
 * loading one. `target-build.wiring.spec.ts` holds it equal to the registered writers.
 */
export const shippedTargetTypeNames: ReadonlyMap<string, readonly string[]> = new Map([
  [typescriptTarget, typescriptReservedTypeNames],
  [pythonTarget, pythonReservedTypeNames],
  [goTarget, []],
  [cliTarget, []],
  [docsTarget, []],
  [openApiTarget, []],
]);
