import type { IMcpDockerPublishingModel } from '@stainlex/sdk-model';
import { dockerCredentialNames } from '@stainlex/writer-kit';

import { dockerImageNamePattern, dockerRegistryPattern } from './docker-image-address.constant.js';

/** The script, with a placeholder for each of the two names the config gives. */
const dockerTagsScript = `#!/usr/bin/env node

// Prints the tags of the MCP server's Docker image for this version, one on each line, the version's own first:
//   node ./bin/docker-tags [version]              the version in package.json unless one is given
//   node ./bin/docker-tags --published [version]  true when the registry has the image of the version, else false
//
// A stable version gets 1.2.3, 1.2, 1 and latest, each only when no newer stable version has it. A prerelease gets its
// own version and its channel, such as beta, and never latest.
//
// ${dockerCredentialNames.username} and ${dockerCredentialNames.token} let it read a private image. They are never printed.

const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const registry = '<registry>';
const imageName = '<image name>';

const versionPattern = /^([0-9]+)[.]([0-9]+)[.]([0-9]+)(?:-([0-9A-Za-z.-]+))?$/;
const imageNamePattern = ${String(dockerImageNamePattern)};
const registryPattern = ${String(dockerRegistryPattern)};

const isDockerHub = registry === 'docker.io';
const host = isDockerHub ? 'registry-1.docker.io' : registry;
const isLocal = /^(?:localhost|127[.]0[.]0[.]1)(?::|$)/.test(host);
const repository = isDockerHub && !imageName.includes('/') ? 'library/' + imageName : imageName;

/** Reads a version's three numbers and the parts of its prerelease; undefined for any other text. */
function parseVersion(text) {
  const match = versionPattern.exec(text);
  return match === null
    ? undefined
    : { text, numbers: match.slice(1, 4).map(Number), prerelease: match[4]?.split('.') ?? [] };
}

/** Orders two parts of a prerelease: numbers by value and before words, words by their letters. */
function comparePart(left, right) {
  const [leftNumber, rightNumber] = [left, right].map((part) => (/^[0-9]+$/.test(part) ? Number(part) : NaN));
  if (Number.isNaN(leftNumber) !== Number.isNaN(rightNumber)) {
    return Number.isNaN(leftNumber) ? 1 : -1;
  }
  const isNumber = !Number.isNaN(leftNumber);
  const [first, second] = isNumber ? [leftNumber, rightNumber] : [left, right];
  return first === second ? 0 : first < second ? -1 : 1;
}

/** Orders two versions as Semantic Versioning does: positive when the left one is newer. */
function compareVersions(left, right) {
  for (let index = 0; index < 3; index += 1) {
    if (left.numbers[index] !== right.numbers[index]) {
      return left.numbers[index] - right.numbers[index];
    }
  }
  if (left.prerelease.length === 0 || right.prerelease.length === 0) {
    return right.prerelease.length - left.prerelease.length;
  }
  for (let index = 0; index < Math.min(left.prerelease.length, right.prerelease.length); index += 1) {
    const order = comparePart(left.prerelease[index], right.prerelease[index]);
    if (order !== 0) {
      return order;
    }
  }
  return left.prerelease.length - right.prerelease.length;
}

/** The word a prerelease starts with, such as beta; undefined for a stable version or one that starts with a number. */
function findChannel({ prerelease }) {
  return /^[A-Za-z]+/.exec(prerelease[0] ?? '')?.[0];
}

/** Chooses the tags of a version, knowing the versions that are published. */
function chooseTags(version, published) {
  const isNewest = (others) => others.every((other) => compareVersions(other, version) <= 0);
  if (version.prerelease.length > 0) {
    const channel = findChannel(version);
    const isChannelTagged =
      channel !== undefined &&
      channel.toLowerCase() !== 'latest' &&
      isNewest(published.filter((other) => findChannel(other) === channel));
    return isChannelTagged ? [version.text, channel] : [version.text];
  }
  const stable = published.filter(({ prerelease }) => prerelease.length === 0);
  const lines = [2, 1, 0].filter((depth) =>
    isNewest(stable.filter(({ numbers }) => numbers.slice(0, depth).join() === version.numbers.slice(0, depth).join())),
  );
  return [version.text, ...lines.map((depth) => version.numbers.slice(0, depth).join('.') || 'latest')];
}

/** Gets the authorization the registry asks for in its refusal. */
async function authorize(challenge) {
  const { ${dockerCredentialNames.username}: username, ${dockerCredentialNames.token}: token } = process.env;
  const basic = username && token ? 'Basic ' + Buffer.from(username + ':' + token).toString('base64') : undefined;
  if (!/^bearer /i.test(challenge)) {
    return basic;
  }
  const readField = (name) => new RegExp(name + '="([^"]*)"', 'i').exec(challenge)?.[1];
  const address = new URL(readField('realm') ?? '');
  if (address.protocol !== 'https:' && !isLocal) {
    throw new Error(registry + ' asks for a login over a connection that is not encrypted');
  }
  address.searchParams.set('service', readField('service') ?? host);
  address.searchParams.set('scope', 'repository:' + repository + ':' + (basic === undefined ? 'pull' : 'pull,push'));
  const response = await fetch(address, {
    headers: basic === undefined ? {} : { authorization: basic },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(registry + ' refused the login (' + response.status + ')');
  }
  const answer = await response.json();
  return 'Bearer ' + (answer.token ?? answer.access_token);
}

/** Lists the versions that have an image. A repository that does not exist yet has none. */
async function listPublished() {
  const origin = (isLocal ? 'http://' : 'https://') + host;
  const tags = [];
  let address = new URL('/v2/' + repository + '/tags/list?n=1000', origin);
  let authorization;
  while (address !== undefined) {
    const ask = () =>
      fetch(address, {
        headers: authorization === undefined ? {} : { authorization },
        signal: AbortSignal.timeout(30_000),
      });
    let response = await ask();
    if (response.status === 401 && authorization === undefined) {
      authorization = await authorize(response.headers.get('www-authenticate') ?? '');
      response = await ask();
    }
    if (response.status === 404) {
      // Any other 404, such as a page of a proxy, says nothing about the image.
      const { errors } = await response.json().catch(() => ({}));
      if (Array.isArray(errors) && errors.some((error) => error?.code === 'NAME_UNKNOWN')) {
        return [];
      }
    }
    if (!response.ok) {
      throw new Error(
        registry + ' did not list the tags of ' + imageName + ' (' + response.status + '). ' +
          'Check that its repository exists and that the login may push to it.',
      );
    }
    const { tags: page } = await response.json().catch(() => ({}));
    if (page !== null && !Array.isArray(page)) {
      throw new Error(registry + ' answered with something else than the tags of ' + imageName);
    }
    tags.push(...(page ?? []));
    const next = /<([^>]+)>[^<]*; *rel="?next"?/i.exec(response.headers.get('link') ?? '')?.[1];
    address = next === undefined ? undefined : new URL(next, address);
    if (address !== undefined && address.origin !== origin) {
      throw new Error(registry + ' continues its list of tags at another address');
    }
  }
  // Someone who pushed by hand may have written v1.2.3.
  return tags.flatMap((tag) => {
    const version = parseVersion(tag.replace(/^v(?=[0-9])/, ''));
    return version === undefined ? [] : [{ ...version, text: tag }];
  });
}

async function main() {
  const words = process.argv.slice(2);
  const isAskingPublished = words[0] === '--published';
  const text =
    words[isAskingPublished ? 1 : 0] ??
    JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf8')).version;
  const version = parseVersion(text);
  if (version === undefined) {
    throw new Error(JSON.stringify(text) + ' is not a version such as 1.2.3 or 1.2.3-beta.1');
  }
  if (!imageNamePattern.test(imageName) || !registryPattern.test(registry)) {
    throw new Error(JSON.stringify(registry + '/' + imageName) + ' is not the name of a Docker image');
  }
  const published = await listPublished();
  const lines = isAskingPublished
    ? [String(published.some((other) => other.text === version.text))]
    : chooseTags(version, published).map((tag) => registry + '/' + imageName + ':' + tag);
  console.log(lines.join('\\n'));
}

main().catch((error) => {
  console.error('ERROR: ' + error.message + (error.cause ? ': ' + (error.cause.message || error.cause.code) : ''));
  process.exitCode = 1;
});
`;

/**
 * Builds the text of `bin/docker-tags`, a Node script that prints the tags one version of the image gets (F31, M9 task
 * 758).
 *
 * @param docker - the registry and the image's name, which the script holds as JSON strings.
 * @returns the script.
 * @remarks
 * - It asks the registry which versions exist, over the API every registry has (the OCI distribution specification: `GET
 *   /v2/<name>/tags/list`), so a patch of an older line never takes `latest` or a line's tag from a newer version. When
 *   the registry does not answer, it fails: a guess could move `latest` back.
 * - It asks for the right to push when it has a token, as `docker push` does. Docker Hub refuses to say anything of a
 *   repository that does not exist yet to someone who may only read.
 * - Docker Hub's registry is reached at `registry-1.docker.io`, and an image name without an owner is in `library`: both
 *   are Docker's own rules.
 */
export function buildDockerTagsScript({
  registry,
  imageName,
}: Pick<IMcpDockerPublishingModel, 'registry'> & { readonly imageName: string }): string {
  return dockerTagsScript
    .replace("'<registry>'", () => JSON.stringify(registry))
    .replace("'<image name>'", () => JSON.stringify(imageName));
}
