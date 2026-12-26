import type { ConsentDescription } from '@cloudflare/workers-oauth-provider';

import { apiName } from '../../src/server-settings';
import type { ClientProperty } from './types';

/** What every page is sent with: it runs nothing, loads nothing, and cannot stand in a frame of another page. */
const pageHeaders = {
  'cache-control': 'no-store',
  'content-security-policy':
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'content-type': 'text/html; charset=utf-8',
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
};

const style = `body { font: 1rem/1.5 system-ui, sans-serif; margin: 3rem auto; max-width: 34rem; padding: 0 1rem }
label { display: block; font-weight: 600; margin-top: 1rem }
input { box-sizing: border-box; font: inherit; padding: .5rem; width: 100% }
button { font: inherit; margin: 1.5rem .5rem 0 0; padding: .5rem 1.25rem }
code { overflow-wrap: anywhere }`;

/** Writes a text into a page. A client chooses its own name, so nothing of it may be read as markup. */
function escapeText(text: string): string {
  return text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
}

/** Creates a page. The body must be escaped already. */
function createPage(title: string, body: string, status = 200, headers = new Headers()): Response {
  for (const [name, value] of Object.entries(pageHeaders)) {
    headers.set(name, value);
  }
  const text = escapeText(title);
  return new Response(
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${text}</title>
<style>${style}</style>
</head>
<body>
<h1>${text}</h1>
${body}
</body>
</html>
`,
    { status, headers },
  );
}

/** Creates the page at `/`, which says how to use the server. */
export function createHomePage(serverUrl: string): Response {
  return createPage(
    `${apiName} MCP server`,
    `<p>This is an MCP server: it lets an AI assistant use the ${escapeText(apiName)} API for you.</p>
<p>Add this address to your assistant. It then asks you to sign in:</p>
<p><code>${escapeText(serverUrl)}</code></p>`,
  );
}

/** Creates a page that says why something did not work. */
export function createProblemPage(problem: string, status: number): Response {
  return createPage('This did not work', `<p>${escapeText(problem)}</p>`, status);
}

/** What the page on which a user signs in is made of. */
export interface ConsentPageParts {
  /** The client that asks. */
  client: ConsentDescription;
  /** Ties the form to this page and this browser. */
  handle: string;
  headers: Headers;
  properties: readonly ClientProperty[];
  /** Where the client is sent its code. */
  redirectUri: string;
  /** What is asked for at the API's authorization server, when the user signs in there next. */
  apiScopes: readonly string[] | null;
}

/** An address that can stand in the policy of a page as it is. Of any other, such as an IPv6 one, the scheme stands there. */
const plainOrigin = /^https?:\/\/[\w.-]+(?::\d+)?$/;

/**
 * Lists where the form of the page may lead. Chrome applies this also to each redirect after the form is sent, so the
 * client's address is among them. An authorization server can send the user on to any site for the sign-in.
 */
function listFormTargets({ redirectUri, apiScopes }: ConsentPageParts): string {
  const { origin, protocol } = new URL(redirectUri);
  const client = plainOrigin.test(origin) ? origin : protocol;
  return ["'self'", ...(apiScopes === null ? [] : ['https:']), client].join(' ');
}

/** Says that the user signs in at the API next, and what the client gets there. */
function describeApiSignIn(scopes: readonly string[]): string {
  const next = `<p>You sign in at ${escapeText(apiName)} next.`;
  if (scopes.length === 0) {
    return `${next}</p>`;
  }
  const items = scopes.map((scope) => `<li><code>${escapeText(scope)}</code></li>`);
  return `${next} This server asks there for:</p>\n<ul>\n${items.join('\n')}\n</ul>`;
}

/** Creates the page that asks a user whether a client may use the API, and for the credentials if it needs any. */
export function createConsentPage(parts: ConsentPageParts): Response {
  const { client, handle, headers, properties, apiScopes } = parts;
  const name = escapeText(client.clientName);
  const publisher =
    client.clientDomain === undefined ?
      'It gave this name itself, and nobody has checked it.'
    : `It is published by <strong>${escapeText(client.clientDomain)}</strong>.`;
  const loopbackWarning =
    client.redirectIsLoopback ?
      '<p><strong>That is a program on this computer.</strong> Go on only if you have just started to sign in from it.</p>'
    : '';
  const next =
    apiScopes !== null ? describeApiSignIn(apiScopes)
    : properties.length === 0 ? ''
    : `<p>This server keeps what you type here encrypted, sends it to the ${escapeText(apiName)} API alone, and never gives it to ${name}.</p>`;
  const page = createPage(
    `Let ${client.clientName} use the ${apiName} API?`,
    `<p>${name} asks to use the ${escapeText(apiName)} API as you. ${publisher}</p>
<p>The access goes to <strong>${escapeText(client.redirectHost)}</strong>.</p>
${loopbackWarning}
${next}
<form method="post" autocomplete="off">
<input type="hidden" name="handle" value="${escapeText(handle)}">
${properties.map(createField).join('\n')}
<button name="decision" value="allow">Allow</button>
<button name="decision" value="deny" formnovalidate>Do not allow</button>
</form>`,
    200,
    headers,
  );
  const policy = pageHeaders['content-security-policy'];
  page.headers.set(
    'content-security-policy',
    policy.replace("form-action 'none'", `form-action ${listFormTargets(parts)}`),
  );
  return page;
}

/** The start of the name of each field that fills an option, so that no option can take the place of another field. */
export const fieldPrefix = 'option.';

function createField({ key, label, description, type, isRequired }: ClientProperty): string {
  const name = escapeText(`${fieldPrefix}${key}`);
  const inputType = type === 'password' ? 'password' : 'text';
  const help = description === null ? '' : `<p>${escapeText(description)}</p>\n`;
  return `<label for="${name}">${escapeText(label)}${isRequired ? '' : ' (optional)'}</label>
${help}<input id="${name}" name="${name}" type="${inputType}"${isRequired ? ' required' : ''}>`;
}
