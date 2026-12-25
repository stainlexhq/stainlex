import { spawnSync } from 'node:child_process';
import { mkdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { emptySdkJson } from '../src/test-support/mcp-server.spec-support.js';
import {
  buildModel,
  typeScriptWriter,
  writeFiles,
} from '../src/test-support/sdk-pipeline.spec-support.js';

/** The checkout, whose TypeScript, Node types and seeded Deno the specs use. */
export const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));

/** The Deno that `pnpm seed:deno` puts in the checkout. */
export const seededDeno = join(
  repositoryRoot,
  '.cache/deno',
  process.platform === 'win32' ? 'deno.exe' : 'deno',
);

/**
 * A petstore: list, read, create and delete a pet, a hidden method, an event stream, a photo
 * upload, and two methods whose paths overlap. */
const specYaml = `openapi: 3.1.0
info: { title: Petstore, version: 1.0.0 }
security: [{ BearerAuth: [] }]
components:
  securitySchemes:
    BearerAuth: { type: http, scheme: bearer }
  schemas:
    Pet:
      type: object
      required: [id, name]
      properties: { id: { type: string }, name: { type: string }, tag: { type: string } }
    PetEvent: { type: object, required: [step], properties: { step: { type: integer } } }
paths:
  /pets:
    get:
      parameters: [{ name: tags, in: query, schema: { type: array, items: { type: string } } }]
      responses:
        '200': { description: OK, content: { application/json: { schema: { type: array, items: { $ref: '#/components/schemas/Pet' } } } } }
    post:
      requestBody:
        required: true
        content:
          application/json: { schema: { type: object, required: [name], properties: { name: { type: string } } } }
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
  /pets/{pet_id}:
    parameters: [{ name: pet_id, in: path, required: true, schema: { type: string } }]
    get:
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
    delete:
      responses: { '204': { description: Gone } }
  /pets/{pet_id}/events:
    parameters: [{ name: pet_id, in: path, required: true, schema: { type: string } }]
    get:
      responses:
        '200': { description: OK, content: { text/event-stream: { schema: { $ref: '#/components/schemas/PetEvent' } } } }
  /pets/{pet_id}/photo:
    parameters: [{ name: pet_id, in: path, required: true, schema: { type: string } }]
    put:
      requestBody:
        required: true
        content: { application/octet-stream: { schema: { type: string, format: binary } } }
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
  /shops/{shop_id}/stock:
    parameters: [{ name: shop_id, in: path, required: true, schema: { type: string } }]
    get:
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
  /shops/main/{section}:
    parameters: [{ name: section, in: path, required: true, schema: { type: string } }]
    get:
      responses:
        '200': { description: OK, content: { application/json: { schema: { $ref: '#/components/schemas/Pet' } } } }
  /vaults/rotate:
    post:
      responses: { '204': { description: Done } }
`;

const configYaml = `organization: { name: petstore, docs: https://docs.petstore.example, contact: dev@petstore.example }
environments: { production: https://api.petstore.example/v1 }
client_settings:
  opts:
    api_key: { type: string, read_env: PETSTORE_API_KEY, auth: { security_scheme: BearerAuth } }
    region: { type: string, nullable: true, read_env: PETSTORE_REGION, send_in_header: X-Region }
    webhook_secret: { type: string, nullable: true, read_env: PETSTORE_WEBHOOK_SECRET }
resources:
  pets:
    models: { pet: Pet, pet_event: PetEvent }
    methods:
      list: get /pets
      create: post /pets
      retrieve: get /pets/{pet_id}
      delete: delete /pets/{pet_id}
      watch: { endpoint: 'get /pets/{pet_id}/events', streaming: { param_discriminator: null, stream_event_model: pets.pet_event } }
      upload_photo: put /pets/{pet_id}/photo
  shops:
    methods:
      stock: get /shops/{shop_id}/stock
      section: get /shops/main/{section}
  vaults:
    methods:
      rotate: { endpoint: post /vaults/rotate, mcp: false }
readme:
  example_requests:
    default: { type: request, endpoint: get /pets, params: {} }
targets:
  typescript: { package_name: petstore, options: { mcp_server: true } }
`;

/**
 * Generates the petstore SDK with its MCP server and compiles both, without the server's packages: only the SDK and
 * TypeScript are linked in, which is all that running code needs.
 *
 * @param name - the scratch folder's name, which may hold spaces and any letter. It lies in the checkout, so that `tsc`
 *   finds the Node types above it, as it does in an SDK.
 * @returns the server's directory, in the SDK's.
 * @throws Error when the SDK or the server cannot be written out.
 */
export async function buildPetstoreServer(name: string): Promise<string> {
  removePetstoreServer(name);
  const sdkDirectory = await writePetstoreSdk(join(repositoryRoot, 'test/e2e/.tmp', name));
  runTypeScript(sdkDirectory, ['-p', 'tsconfig.build.json']);

  const serverDirectory = join(sdkDirectory, 'packages/mcp-server');
  const modules = join(serverDirectory, 'node_modules');
  mkdirSync(modules);
  symlinkSync(sdkDirectory, join(modules, 'petstore'), 'junction');
  const typescript = realpathSync(join(repositoryRoot, 'node_modules/typescript'));
  symlinkSync(typescript, join(modules, 'typescript'), 'junction');
  // Not checked here, as the packages that declare the types are not there. `test/e2e` installs and checks them.
  runTypeScript(serverDirectory, ['-p', 'tsconfig.json', '--noCheck']);
  return serverDirectory;
}

/**
 * Removes what {@link buildPetstoreServer} wrote.
 *
 * @param name - the scratch folder's name.
 */
export function removePetstoreServer(name: string): void {
  const scratch = join(repositoryRoot, 'test/e2e/.tmp', name);
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** Generates the SDK into a scratch folder, and gives its directory. */
async function writePetstoreSdk(scratch: string): Promise<string> {
  mkdirSync(scratch, { recursive: true });
  const model = await buildModel(scratch, specYaml, configYaml);
  const files = await typeScriptWriter.write(model, {
    generatorVersion: '0.0.0-test',
    sdkJson: emptySdkJson,
    dependencyReleases: new Map(),
  });
  const sdkDirectory = join(scratch, 'sdk');
  writeFiles(sdkDirectory, files);
  return sdkDirectory;
}

/** Runs the checkout's `tsc`. */
function runTypeScript(directory: string, args: readonly string[]): void {
  const run = spawnSync(
    process.execPath,
    [join(repositoryRoot, 'node_modules/typescript/bin/tsc'), ...args],
    { cwd: directory, encoding: 'utf8' },
  );
  if (run.status !== 0) {
    throw new Error(`tsc in ${directory} failed: ${run.stdout}${run.stderr}`);
  }
}
