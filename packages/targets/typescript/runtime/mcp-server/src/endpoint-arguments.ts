import { File } from 'node:buffer';

import type { EndpointTool } from './endpoint-tools.js';

/** Says why an input cannot be sent. */
export class ArgumentError extends Error {}

/** What a tool was called with, or an object in it. */
type InputObject = Readonly<Record<string, unknown>>;

/**
 * Puts the inputs of a tool where its method takes them: first those that are arguments of their own, then the object with
 * the rest. The method's last argument, the options of the request, is never among them.
 *
 * @param input what the model sent, already checked against the tool's input schema.
 * @throws ArgumentError when a file is not base64.
 */
export function toCallArguments(tool: EndpointTool, input: InputObject): unknown[] {
  const values = tool.files.reduce((read, path) => readFiles(read, path) as InputObject, input);
  // Only what was sent: an object has inherited names too, such as `constructor`.
  const readValue = (name: string): unknown => (Object.hasOwn(values, name) ? values[name] : undefined);
  const positional = tool.positional.map(readValue);
  if (!tool.hasParams) {
    return positional;
  }
  const spread = tool.spread === null ? undefined : readValue(tool.spread);
  const fields = Object.entries(values)
    .filter(([name]) => name !== tool.spread && !tool.positional.includes(name))
    .map(([name, value]) => [Object.hasOwn(tool.renamed, name) ? tool.renamed[name] : name, value]);
  // The named fields come last, so that a spread one cannot replace a part of the path.
  return [...positional, { ...(isObject(spread) ? spread : {}), ...Object.fromEntries(fields) }];
}

/** Turns what stands at a path in a value into files. A value of another shape stays as it is. */
function readFiles(value: unknown, path: readonly string[]): unknown {
  const [step, ...rest] = path;
  if (step === undefined) {
    return readFile(value);
  }
  if (Array.isArray(value)) {
    return step === '*' ? value.map((item) => readFiles(item, rest)) : value;
  }
  if (!isObject(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([name, child]) => [
      name,
      step === '*' || step === name ? readFiles(child, rest) : child,
    ]),
  );
}

function readFile(value: unknown): unknown {
  if (!isObject(value) || typeof value['data'] !== 'string') {
    return value;
  }
  const data = value['data'].replace(/\s/g, '');
  if (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) {
    throw new ArgumentError(
      'A file is not valid base64, so nothing was sent. Send its bytes as base64 text in "data".',
    );
  }
  const name = typeof value['name'] === 'string' ? value['name'] : 'file';
  return new File([Buffer.from(data, 'base64')], name);
}

function isObject(value: unknown): value is InputObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
