/**
 * The images a generated MCP server's image is built from: a tag that says what each is, and the digest that decides (M9
 * task 758).
 *
 * @remarks
 * A digest names one content for ever, so the same release builds from the same bases, and a new base arrives only with
 * a new stainlex. Each is the digest of the tag's index, which holds every kind of processor, read with `docker buildx
 * imagetools inspect <tag>` on 2026-12-26. How and when to move them: `wiki/02-spec/f39-publishing.md`, "Moving the base
 * images". Deno's tag has the version `mcpDenoVersions.installed`, which a spec compares.
 */
export const dockerBaseImages = {
  node: 'node:24-alpine@sha256:deb5d6677935319519001805859a80efb24b45a7e9e291f574809f3b938eba6f',
  deno: 'denoland/deno:alpine-2.9.9@sha256:745ae2e79e43783b1847e2ab2af42d1ce86ae16ac8c48957ced7c227483b4ff4',
  alpine: 'alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e',
};
