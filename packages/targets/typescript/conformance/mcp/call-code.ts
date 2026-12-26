import type { IConformanceMethodName } from '../src/interfaces/i-conformance-method-name';
import type { IJsonObject } from '../src/interfaces/i-json-value';

/**
 * Writes the code that makes one scenario call, as a model would write it for the code tool.
 *
 * @param method - the SDK method, from the manifest.
 * @param args - the call's arguments by wire name.
 * @returns the text of `run(client)`, which returns what the method gives.
 */
export function writeCallCode(method: IConformanceMethodName, args: IJsonObject = {}): string {
  const { positionalArguments, memberPath } = method;
  const fields = Object.entries(args).filter(([name]) => !positionalArguments.includes(name));
  const values = [
    ...positionalArguments.map((name) => args[name] ?? null),
    ...(fields.length === 0 ? [] : [Object.fromEntries(fields)]),
  ].map((value) => JSON.stringify(value));

  return `async function run(client) {
  return await client.${memberPath.join('.')}(${values.join(', ')});
}`;
}
