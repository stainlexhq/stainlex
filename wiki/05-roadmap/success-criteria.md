---
title: Success criteria
count: 10
---

# Success criteria

Stainlex is an open-source SDK generator with the full functionality of Stainless and native
`stainless.yml` migration. **v1.0** (phases 1–3 of the [build order](build-order.md)) ships when all ten
criteria below hold. The metrics behind them are defined in the [success metric](../00-orientation/success-metric.md).

1. **Zero breaking changes on migration.** For at least three reference SDKs in each of TypeScript
   and Python, and for every verifiable one in Go (D275), the previous Stainless release's public-API tests compile and pass against stainlex
   output after `stainlex migrate` and `stainlex adopt` ([output parity](../04-migration/output-parity.md)).
2. **Config acceptance.** Every documented `stainless.yml` key in the [key mapping](../04-migration/key-mapping.md)
   is either honoured, or (for targets after v1) accepted with a `Config/NotYetHonoured` Warning that
   skips only that target. None is silently
   dropped.
3. **Extension acceptance.** Every documented `x-stainless-*` extension that affects TypeScript, Python
   or Go output is honoured ([F8](../02-spec/f08-openapi-extensions.md)).
4. **Runtime conformance.** TypeScript, Python and Go each pass 100 % of the conformance suite
   ([F20](../02-spec/f20-target-contract.md)).
5. **Custom code survives.** Adopting each reference repo and then running ten regenerations loses zero
   lines of custom code. Every unmergeable change surfaces as a conflict PR
   ([F37](../02-spec/f37-custom-code-preservation.md)).
6. **Determinism.** Two runs on two operating systems (Linux and Windows) produce byte-identical output
   ([P3](../01-principles/principles.md)).
7. **Releases flow.** A reference repo goes from a spec change to a published package on npm, PyPI and
   the Go module proxy using only the customer's own CI ([F38](../02-spec/f38-versioning-and-release.md), [F39](../02-spec/f39-publishing.md)).
8. **Preview builds.** A spec pull request gets a PR comment with per-target results, installable preview
   packages and an SDK diff ([F40](../02-spec/f40-preview-builds-and-ci.md)).
9. **Studio parity.** A user can do everything the CLI does from the self-hosted Studio, and the
   language server shows identical diagnostics ([F43](../02-spec/f43-studio.md), [F44](../02-spec/f44-language-server.md)).
10. **Diagnostics.** Every diagnostic has a stable code, a severity, a location and a suggested fix. The
    catalogue is documented ([F4](../02-spec/f04-diagnostics.md)).
