# Security policy

## Supported versions

| Version | Supported |
|---|---|
| 0.4.x | Yes |
| Earlier than 0.4 | No |

Only the latest `0.4.x` release receives security fixes.

## Reporting a vulnerability

Report it privately through GitHub's private vulnerability reporting: open the
[Security tab](https://github.com/stainlexhq/stainlex/security) of the repository and choose
**Report a vulnerability**. Please do not open a public issue or pull request for a security problem.

## What to report

- A way to make stainlex write outside the directory it was given, or overwrite custom code it promises to keep.
- Code execution, or a leak of secrets or credentials, through a crafted spec, config or monitor definition.
- A flaw in the monitor image or the release artefacts (the npm package, the container image, `SHA256SUMS`), including
  a signature or provenance that does not verify.
- A vulnerable dependency that stainlex actually exposes.

Reports about the SDKs stainlex generates are welcome too when the flaw comes from the generator rather than from
your spec.

## What happens next

You get an acknowledgement, a fix or a reasoned decision, and credit in the release notes if you want it. Please give
the maintainer reasonable time to ship a fix before you disclose the issue publicly.

## Bounty

There is no bug bounty. Reports are appreciated and credited.

## Verifying a release

[README: Verify a release](README.md#verify-a-release) shows how to check the signatures, provenance and
checksums of a release.
