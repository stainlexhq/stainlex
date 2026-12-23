// Converts one OpenAPI JSON file in this fresh process and prints the collection as JSON. Run by
// `openapi-to-postman.collection-converter.process.spec.ts`, which compares two such processes.
// Usage: node convert-in-process.mjs <converter directory> <openapi file>
import { readFileSync } from 'node:fs';
import { register } from 'node:module';
import process from 'node:process';

register('../../../../apps/cli/tools/source-loader.mjs', import.meta.url);

const [converterDirectory, documentPath] = process.argv.slice(2);
const { OpenApiToPostmanCollectionConverter } =
  await import('../../src/services/openapi-to-postman.collection-converter.ts');
const collection = await new OpenApiToPostmanCollectionConverter(converterDirectory).convert(
  JSON.parse(readFileSync(documentPath, 'utf8')),
);
process.stdout.write(JSON.stringify(collection));
