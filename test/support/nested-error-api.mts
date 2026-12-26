/**
 * An API whose every method declares the same five errors, all with one deeply nested body: what the docs' error
 * responses cost a build is measured on it (R76).
 */

import type { INestedErrorApi } from './interfaces/i-nested-error-api.mjs';

/** The error statuses each method declares. */
const errorStatuses = ['400', '401', '404', '409', '500'];

/** The fields of what each method returns: as many as a resource of a real API has. */
const resourceFields = Array.from({ length: 20 }, (_, index) => `field_${index}: { type: string }`);

/**
 * Writes the API.
 *
 * @param methodCount - how many methods it has.
 * @param levelCount - how many schemas are nested in the error body: each holds three of the next one.
 * @returns the spec and the config.
 */
export function writeNestedErrorApi(methodCount: number, levelCount: number): INestedErrorApi {
  const methods = Array.from({ length: methodCount }, (_, index) => index);
  const errors = errorStatuses.map(
    (status) =>
      `        '${status}': { description: Failed., content: { application/json: { schema: { $ref: '#/components/schemas/Level0' } } } }`,
  );
  const levels = Array.from({ length: levelCount }, (_, level) => {
    const next = `{ $ref: '#/components/schemas/Level${level + 1}' }`;
    const parts =
      level + 1 === levelCount ? '' : `, first: ${next}, second: ${next}, third: ${next}`;
    return `    Level${level}: { type: object, properties: { code: { type: string }${parts} } }`;
  });
  return {
    specYaml: [
      'openapi: 3.0.3',
      'info: { title: Nested error API, version: 1.0.0 }',
      'paths:',
      ...methods.flatMap((index) => [
        `  /things/${index}:`,
        '    get:',
        '      responses:',
        "        '200': { description: A thing., content: { application/json: { schema: { $ref: '#/components/schemas/Resource' } } } }",
        ...errors,
      ]),
      'components:',
      '  schemas:',
      `    Resource: { type: object, properties: { ${resourceFields.join(', ')} } }`,
      ...levels,
    ].join('\n'),
    configYaml: [
      'organization: { name: acme }',
      'environments: { production: https://api.acme.example }',
      'resources:',
      '  things:',
      '    methods:',
      ...methods.map((index) => `      read_${index}: get /things/${index}`),
      'targets:',
      '  typescript: { package_name: acme }',
    ].join('\n'),
  };
}
