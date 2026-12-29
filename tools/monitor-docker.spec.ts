import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

const repositoryRoot = join(import.meta.dirname, '..');

/**
 * Reads a repository file as text.
 *
 * @param relativePath - the path from the repository root.
 * @returns the file's text.
 */
function readRepositoryFile(relativePath: string): string {
  return readFileSync(join(repositoryRoot, relativePath), 'utf8');
}

const dockerfile = readRepositoryFile('docker/monitor/Dockerfile');
const compose = readRepositoryFile('docker/monitor/compose.example.yml');

/** The Dockerfile's instruction lines: comments and blank lines dropped. */
const dockerfileInstructions = dockerfile
  .split('\n')
  .filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'))
  .join('\n');

/** The seed stage's instructions: from its `FROM` up to the next stage's. */
const seedStage = dockerfileInstructions.slice(
  dockerfileInstructions.indexOf(' AS seed\n'),
  dockerfileInstructions.lastIndexOf('\nFROM '),
);

/** The runtime stage's instructions: from the last `FROM` to the end. */
const runtimeStage = dockerfileInstructions.slice(dockerfileInstructions.lastIndexOf('\nFROM '));

/** The base every stage builds on: the full version tag, then the image index digest. */
const pinnedBaseImage = /^node:26\.\d+\.\d+-bookworm-slim@sha256:[0-9a-f]{64}$/u;

/** The one published image name every file that mentions the monitor image must carry. */
const monitorImageName = 'ghcr.io/stainlexhq/stainlex-monitor';

describe('the monitor daemon image files', () => {
  it('installs the CLI from the packed tarball and copies no checkout', () => {
    // Unpacked into /opt/stainlex/cli, where `npm ci` installs exactly the package's npm-shrinkwrap.json. An
    // `npm install <tarball>` re-resolves the tree, because npm honours a dependency's shrinkwrap only when the
    // registry marks it, and a local tarball is never marked.
    const install = [
      'tar -xzf /tmp/stainlex-cli.tgz -C /opt/stainlex/cli --strip-components=1',
      'cd /opt/stainlex/cli',
      'npm ci --omit=dev --ignore-scripts',
      'ln -s /opt/stainlex/cli/dist/stainlex.mjs /usr/local/bin/stainlex',
    ];
    for (const stage of [seedStage, runtimeStage]) {
      for (const step of install) {
        expect(stage).toContain(step);
      }
    }
    expect(dockerfileInstructions).not.toMatch(/npm (?:install|i)\b[^\n]*\.tgz/u);
    // The build context is docker/monitor/: only the tarball and the health script are taken from it.
    const contextSources = [
      ...dockerfileInstructions.matchAll(/^COPY (?!--from=)(?:--\S+ )*(\S+) /gmu),
      ...dockerfileInstructions.matchAll(/--mount=type=bind,source=([^,\s]+)/gu),
    ].map((match) => match[1]);
    expect(new Set(contextSources)).toEqual(new Set(['stainlex-cli.tgz', 'healthcheck.mjs']));
    expect(dockerfileInstructions).not.toMatch(/\/app\b|pnpm|corepack|COPY \. /u);
    expect(existsSync(join(repositoryRoot, '.dockerignore'))).toBe(false);
    expect(readRepositoryFile('.gitignore')).toMatch(/^docker\/monitor\/\*\.tgz$/mu);
  });

  it('seeds Deno with stainlex monitor setup', () => {
    expect(dockerfileInstructions).toMatch(/^FROM --platform=linux\/amd64 node:\S+ AS seed$/mu);
    expect(seedStage).toContain('STAINLEX_CACHE_DIR=/opt/stainlex-cache');
    expect(seedStage).toMatch(/^RUN stainlex monitor setup$/mu);
    expect(runtimeStage).toContain(
      'COPY --from=seed --chown=node:node /opt/stainlex-cache /opt/stainlex-cache',
    );
    expect(runtimeStage).toContain('STAINLEX_CACHE_DIR=/opt/stainlex-cache');
    // monitor setup downloads and checks the pinned Deno itself (D-11): no second pin, no hand download.
    expect(dockerfileInstructions).not.toMatch(/\bdeno[-@ /]v?\d+\.\d+\.\d+|curl|sha256sum/u);
  });

  it('runs stainlex monitor daemon with the state on /state', () => {
    expect(runtimeStage).toContain('VOLUME /state');
    expect(runtimeStage).toContain('WORKDIR /work');
    expect(runtimeStage).toContain(
      'ENTRYPOINT ["stainlex", "monitor", "daemon", "--state", "/state/state.json"]',
    );
  });

  it('checks health with the health script', () => {
    expect(runtimeStage).toContain('COPY healthcheck.mjs /opt/stainlex/healthcheck.mjs');
    // The package folder holds only the package: nothing is copied into it.
    expect(dockerfileInstructions).not.toMatch(/^COPY [^\n]*\/opt\/stainlex\/cli\b/mu);
    // The grace before the daemon's first health write is the start period, not the script (D-9).
    expect(runtimeStage).toMatch(
      /^HEALTHCHECK --interval=60s --timeout=10s --start-period=2m --retries=3 CMD \["node", "\/opt\/stainlex\/healthcheck\.mjs"\]$/mu,
    );
    expect(dockerfileInstructions.match(/^HEALTHCHECK /gmu)).toHaveLength(1);
    // The script's default file is the one the daemon writes beside /state/state.json.
    expect(readRepositoryFile('docker/monitor/healthcheck.mjs')).toContain(
      "const defaultHealthPath = '/state/daemon-health.json';",
    );
  });

  it('labels the image with source, version, licence and revision', () => {
    expect(runtimeStage).toMatch(/^ARG VERSION$/mu);
    expect(runtimeStage).toMatch(/^ARG REVISION$/mu);
    expect(runtimeStage).toContain(
      'org.opencontainers.image.source="https://github.com/stainlexhq/stainlex"',
    );
    expect(runtimeStage).toMatch(/org\.opencontainers\.image\.version="\$\{VERSION\}"/u);
    expect(runtimeStage).toContain('org.opencontainers.image.licenses="AGPL-3.0-or-later"');
    expect(runtimeStage).toMatch(/org\.opencontainers\.image\.revision="\$\{REVISION\}"/u);
  });

  it('runs as a non-root user', () => {
    const userLines = dockerfileInstructions.split('\n').filter((line) => line.startsWith('USER '));
    expect(userLines.at(-1)).toBe('USER node');
  });

  it('pins the base image to a version tag and a digest, never latest', () => {
    const baseImages = [
      ...dockerfileInstructions.matchAll(/^FROM (?:--platform=\S+ )?(\S+)/gmu),
    ].map((match) => match[1] ?? '');
    expect(baseImages).toHaveLength(2);
    expect(baseImages[0]).toMatch(pinnedBaseImage);
    expect(baseImages[1]).toBe(baseImages[0]);
  });

  it('bakes no secret or .env into the image', () => {
    expect(dockerfileInstructions).not.toMatch(
      /\bENV\b[^\n]*(WEBHOOK|TOKEN|SECRET|PASSWORD|KEY)/iu,
    );
    expect(dockerfileInstructions).not.toMatch(
      /\bARG\b[^\n]*(WEBHOOK|TOKEN|SECRET|PASSWORD|KEY)/iu,
    );
    expect(dockerfileInstructions).not.toMatch(/\.env\b|\.npmrc/u);
    expect(compose).toContain('env_file:');
    expect(compose).not.toMatch(/https:\/\/hooks\.slack\.com/u);
  });

  it('restarts unless stopped in the compose example', () => {
    expect(compose).toMatch(/^\s+restart: unless-stopped$/mu);
    expect(compose).toContain('monitor-state:/state');
  });

  it('pulls the released image in the compose example', () => {
    expect(compose).toContain(`    image: ${monitorImageName}:0.1\n`);
    expect(compose).not.toMatch(/^\s+build:/mu);
  });

  it('pins every stage and the compose service to linux/amd64', () => {
    const fromLines = dockerfileInstructions.split('\n').filter((line) => line.startsWith('FROM '));
    expect(fromLines.length).toBeGreaterThan(0);
    for (const line of fromLines) {
      expect(line).toMatch(/^FROM --platform=linux\/amd64 /u);
    }
    expect(compose).toMatch(/^\s+platform: linux\/amd64$/mu);
  });
});

const cloudRunDockerfile = readRepositoryFile(
  'packages/monitor/templates/gcp-Dockerfile.cloud-run',
);

/** The Cloud Run Dockerfile's instruction lines: comments and blank lines dropped. */
const cloudRunInstructions = cloudRunDockerfile
  .split('\n')
  .filter((line) => line.trim() !== '' && !line.trimStart().startsWith('#'))
  .join('\n');

describe('the Cloud Run image template', () => {
  it('derives from the released monitor image at the CLI version', () => {
    expect(cloudRunInstructions).toContain(`FROM ${monitorImageName}:__STAINLEX_VERSION__\n`);
    expect(cloudRunInstructions).toContain('COPY --chown=node:node monitors /work/monitors');
  });

  it('starts monitor serve with the variables expanded', () => {
    expect(cloudRunInstructions).toContain(
      'ENTRYPOINT ["sh", "-c", "exec stainlex monitor serve --state \\"$STAINLEX_MONITOR_STATE\\" --report-prefix \\"$STAINLEX_MONITOR_REPORTS\\""]',
    );
    expect(cloudRunInstructions.match(/^ENTRYPOINT /gmu)).toHaveLength(1);
  });

  it('turns off the inherited daemon healthcheck', () => {
    expect(cloudRunInstructions).toMatch(/^HEALTHCHECK NONE$/mu);
  });

  it('names one image in the Dockerfile header, the template and the compose example', () => {
    const header = cloudRunDockerfile.slice(0, cloudRunDockerfile.indexOf('\nFROM '));
    const composeInstructions = compose
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('#'))
      .join('\n');
    const imageNames = [header, cloudRunInstructions, composeInstructions].flatMap((text) =>
      [...text.matchAll(/ghcr\.io\/[\w./-]+?(?=[:\s`]|$)/gmu)].map((match) => match[0]),
    );
    expect(imageNames).toHaveLength(3);
    expect(new Set(imageNames)).toEqual(new Set([monitorImageName]));
  });

  it('bakes no secret and sets no port', () => {
    expect(cloudRunInstructions).not.toMatch(/\b(ENV|ARG|EXPOSE)\b/u);
  });
});

const smokeScript = readRepositoryFile('docker/monitor/smoke-test.sh');
const smokeCheck = readRepositoryFile('docker/monitor/smoke/monitors/scripted.monitor.yml');

describe('the monitor image smoke test', () => {
  it('runs the smoke check offline, as non-root, under 600 MB', () => {
    // Strict mode, so a failing command ends the script.
    expect(smokeScript).toMatch(/^set -euo pipefail$/mu);
    // Offline, with the image's daemon entrypoint replaced and the smoke files mounted.
    expect(smokeScript).toContain('docker run --rm --network none --entrypoint sh');
    expect(smokeScript).toContain('/smoke:ro');
    expect(smokeScript).toContain('stainlex monitor run --dir /smoke/monitors');
    // The exit code, the user and the size are each asserted.
    expect(smokeScript).toContain('if [ "$status" -ne 0 ]');
    expect(smokeScript).toContain('id -u');
    expect(smokeScript).toContain('[ "$uid" = "0" ]');
    expect(smokeScript).toContain("docker image inspect --format '{{.Size}}'");
    expect(smokeScript).toContain('limit_bytes=600000000');
    // The check has a script, and the script uses one of the pinned libraries.
    expect(smokeCheck).toMatch(/^\s+scripts:\n\s+after:/mu);
    expect(smokeCheck).toContain('_.max');
    // The check calls the loopback port the script starts the server on.
    const port = /^port=(\d+)$/mu.exec(smokeScript)?.[1];
    expect(port).toBeDefined();
    expect(smokeCheck).toContain(`http://127.0.0.1:${String(port)}/`);
  });

  it('waits for its server and refuses option-like references', () => {
    // A reference starting with `-` is refused before any docker command.
    expect(smokeScript).toMatch(/case "\$image" in\n\s+-\*\)/u);
    expect(smokeScript.indexOf('case "$image" in')).toBeLessThan(smokeScript.indexOf('docker run'));
    // The server is polled with a bounded loop, and a clear failure ends the run before `monitor run`.
    expect(smokeScript).toContain('for _ in $(seq 1 50); do');
    expect(smokeScript).toContain('smoke server did not accept a connection');
    expect(smokeScript.indexOf('smoke server did not accept')).toBeLessThan(
      smokeScript.indexOf('stainlex monitor run'),
    );
  });
});
