#!/usr/bin/env node
// Generates `docs/cli/guides/status-page-api.md`, the public reference of the status page's API (F50, D264), from the same
// OpenAPI document that the admin's screen "API" is drawn from. It has placeholders in place of anybody's addresses.
// `--check` (run by `pnpm harness`) writes nothing and exits 1 when the page is stale.
//
// Usage: node tools/generate-status-api-reference.mjs [--check]

import { readFile, writeFile } from 'node:fs/promises';
import { register } from 'node:module';
import process from 'node:process';

const pageName = 'docs/cli/guides/status-page-api.md';
const pageUrl = new URL(`../${pageName}`, import.meta.url);

register('../apps/cli/tools/source-loader.mjs', import.meta.url);
const load = (path) => import(new URL(`../packages/status-server/src/${path}`, import.meta.url));
const { buildApiDocument } = await load('services/api-document.function.ts');
const { apiScreenWords: words } = await load('constants/api-screen-words.constant.ts');
const { requestLimits } = await load('constants/request-limits.constant.ts');
const { requestRates } = await load('constants/request-rates.constant.ts');
const { apiRules } = await load('constants/api-rules.constant.ts');
const { buildApiCommandLines, describeApiType, listApiFields, listReferenceCalls } = await load(
  'services/api-reference.function.ts',
);

/** @typedef {import('../packages/status-server/src/interfaces/i-api-reference-call.js').IApiReferenceCall} Call */
/** @typedef {import('../packages/status-server/src/interfaces/i-api-field.js').IApiField} Field */

const document = buildApiDocument();
const [{ url: address }] = document.servers;

/** @returns {string} a block of code */
const toBlock = (language, code) => `\`\`\`${language}\n${code}\n\`\`\``;

/** @param {string} name @returns {string} a link to the shape with that name on this page */
const toShapeLink = (name) => `[${name}](#${name.toLowerCase()})`;

/**
 * @param {readonly Field[]} fields the fields
 * @param {(type: string) => boolean} isOpened whether the fields inside one of this type are listed under it
 * @param {string} indent the spaces before each line
 * @returns {string[]} a line for each field
 */
function renderFields(fields, isOpened, indent = '') {
  return fields.flatMap(({ name, type, note, text, words: choices, fields: inside }) => {
    const linkedType = type.replace(
      /list of ([A-Z]\w+)/,
      (_, shape) => `list of ${toShapeLink(shape)}`,
    );
    const facts = note === '' ? linkedType : `${linkedType}, ${note}`;
    const oneOf =
      choices.length === 0
        ? ''
        : ` ${words.call.oneOf} ${choices.map((choice) => `\`${choice}\``).join(', ')}.`;
    return [
      `${indent}- \`${name}\` (${facts}): ${text}${oneOf}`.replace(/: $/, ''),
      ...(isOpened(type) ? renderFields(inside, isOpened, `${indent}  `) : []),
    ];
  });
}

/** @param {string} type @returns {boolean} whether a field of this type has no shape of its own on the page */
const isWithoutShape = (type) => !/list of [A-Z]/.test(type);

/** @param {Call} call @returns {string} the commands */
function renderCommands(call) {
  const { requestBody } = call.operation;
  const examples = Object.values(requestBody?.content['application/json'].examples ?? {});
  const toCommand = (body) => {
    const { powerShell, unix } = buildApiCommandLines(call, address, 'PAGE_ID', body);
    return `${toBlock('sh', unix)}\n\nIn PowerShell:\n\n${toBlock('powershell', powerShell)}`;
  };
  const alone = requestBody?.required === true ? [] : [['', toCommand()]];
  const all = [
    ...alone,
    ...examples.map(({ summary, value }) => [`${summary}:\n\n`, toCommand(value)]),
  ];
  return all
    .map(([title, command]) => (all.length === 1 ? command : `${title}${command}`))
    .join('\n\n');
}

/** @param {Call} call @returns {string} what comes back */
function renderAnswer({ operation }) {
  const [[status, { description, content }]] = Object.entries(operation.responses);
  const schema = content?.['application/json'].schema;
  const name = (schema?.items ?? schema)?.$ref.split('/').at(-1);
  const shape =
    name === undefined ? '' : ` It is ${schema.items ? 'a list of' : 'one'} ${toShapeLink(name)}.`;
  return `**Answers** \`${status}\`: ${description}${shape}`;
}

/** @param {Call} call @returns {string} one call */
function renderCall(call) {
  const { method, path, operation } = call;
  const { summary, description, requestBody } = operation;
  const schema = requestBody?.content['application/json'].schema;
  const parameters = operation.parameters
    .filter(({ name }) => name !== 'page_id')
    .map((parameter) => {
      const facts = `${describeApiType(parameter.schema)}, ${words.call.inPlace[parameter.in]}`;
      return `- \`${parameter.name}\` (${facts}): ${parameter.description}`;
    });
  return [
    `### ${summary}`,
    `\`${method} ${path}\` · ${words.call.scope[operation['x-key-scope']]}`,
    description,
    renderCommands(call),
    ...(parameters.length === 0 ? [] : [`**${words.call.parameters}**`, parameters.join('\n')]),
    ...(schema === undefined
      ? []
      : [
          `**${words.call.body}**`,
          renderFields(listApiFields(schema, 'body'), isWithoutShape).join('\n'),
        ]),
    renderAnswer(call),
  ].join('\n\n');
}

/** @returns {string} the calls of each resource under its heading */
function renderResources() {
  const calls = listReferenceCalls(document);
  return document.tags
    .map(({ name, description }) => {
      const own = calls.filter(({ operation }) => operation.tags.includes(name));
      return [`## ${name}`, description, ...own.map(renderCall)].join('\n\n');
    })
    .join('\n\n');
}

/** @returns {string} the shapes of the answers, each once */
function renderShapes() {
  return Object.entries(document.components.schemas)
    .map(([name, schema]) =>
      [
        `### ${name}`,
        schema.description,
        renderFields(listApiFields(schema, 'answer'), isWithoutShape).join('\n'),
      ].join('\n\n'),
    )
    .join('\n\n');
}

const { rules } = words;
const { operation: longestCall } = listReferenceCalls(document).find(
  ({ operation }) => operation.operationId === 'createComponent',
);
const errorRows = Object.entries(longestCall.responses)
  .filter(([, answer]) => '$ref' in answer)
  .map(([status, { $ref: reference }]) => {
    const { description } = document.components.responses[reference.split('/').at(-1)];
    return `| \`${status}\` | ${description} |`;
  });

const page = `---
title: The status page API
description: "Every call of the API of a stainlex status page: components, incidents, planned downtime and drafts, in the shapes of the Statuspage API, with a command for each."
order: 15
group: Guides
---

# The status page API

<!-- Generated by tools/generate-status-api-reference.mjs. Do not edit it: run \`pnpm docs:cli\`. -->

${words.note}

Everybody who is signed in to the admin finds the same reference there, under **API**, with the address and the id of their own page in every command. There they can also try the calls that read, and download it as \`openapi.json\`: ${words.file.text.replace(/^openapi\.json describes/, 'it describes')}

## Start

1. **The address** is your \`adminUrl\`. The examples have \`${address}\`.
2. **The page id** stands on the page **API** of the admin. The examples have \`PAGE_ID\`.
3. **A key** is made by an owner under **People and keys**, and shown once. Put it in place of \`YOUR_KEY\`. Never write a key into code that others can read.

A key goes into the header \`Authorization: Bearer YOUR_KEY\`. \`Authorization: OAuth YOUR_KEY\`, as Statuspage has it, works too.

## ${rules.title}

- **${rules.limit}.** ${rules.limitText(requestRates.api.maxRequests)}
- **${rules.scopes}.** ${rules.scopesText}
- **${rules.bodies}.** ${rules.bodiesText.replace('component[status]', '`component[status]`')}
- **${rules.size}.** ${rules.sizeText(requestLimits.maxBodyBytes / 1024, apiRules.maxListEntries)}
- **${rules.repeats}.** ${rules.repeatsText}
- **${rules.errors}.** ${rules.errorsText}

| Status | When |
|---|---|
${errorRows.join('\n')}

${renderResources()}

## Shapes

What the calls answer. Every field is always there, unless it says otherwise.

${renderShapes()}
`;

if (!process.argv.includes('--check')) {
  await writeFile(pageUrl, page);
  console.log(`Wrote ${pageName}.`);
} else if ((await readFile(pageUrl, 'utf8').catch(() => '')) === page) {
  console.log(`${pageName} is current.`);
} else {
  console.log(`${pageName} is stale. Run \`pnpm docs:cli\` and commit the result.`);
  process.exitCode = 1;
}
