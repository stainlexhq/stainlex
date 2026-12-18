---
title: Decision log — phase 3, M18
count: 8
date: 2026-12-15
---

# Decision log — phase 3, M18

These are the proposed decisions about **stainlex**, the open-source SDK generator with the full functionality of
Stainless and native `stainless.yml` migration, for milestone M18: the Python and Go gaps found in the maintainer's
evaluation of CLI 0.1.3 ([M18 design](../07-implementation/phase-3/m18-python-go-gaps-design-v1.md)). They continue
the numbering of [decision log — phase 3](decision-log-phase-3.md), which ends at D146. **Every entry is proposed**,
pending the maintainer's rulings on H-1 to H-26. Each says what it costs if wrong.

### D147 — A 0.1.4 hotfix for six user-blocking defects (approved 2026-12-15)

Dated 2026-12-15; pending H-1 to H-4 and H-21. `adopt` reads bounded git output; `diff --breaking` reports only
errors the base does not have; Python and Go conformance refuse cleanly outside a checkout; TypeScript imports a
cross-resource page item; Go writes `go.sum` and gofmt-clean comments. They ship on `hotfix/0.1.4` into `main` (D141).

**Why.** Each blocks a user today and is fixable in one place with a failing case to test.

**Cost if wrong.** Low. Each fix is local; `go.sum` amends M5 design decision 10 (no `go.sum`).

### D148 — Skip unsupported members with a warning, on request (approved 2026-12-15)

Dated 2026-12-15; pending H-5 to H-8. Every unwritable-shape error carries a patch adding the target to the member's
Stainless `skip` list, applied by `lint --fix`; `build --skip-unsupported` (name pending) skips them for one run, with
one Warning each and exit 0. A skipped member is absent, as with `skip`. Off by default.

**Why.** One unsupported method blocked a whole SDK; P6 still holds because every skip is explicit and reported.

**Cost if wrong.** Low. A flag and a patch; removing them restores 0.1.3's behaviour.

### D149 — Diagnostics speak to users; internal detail behind `--debug` (approved 2026-12-15)

Dated 2026-12-15; pending H-9 and H-10. Messages name the unsupported shape and the way forward; owners, phases and
evidence refs move to a `detail` field printed with `--debug` and always in JSON. Repeated Notes print as one line.

**Why.** Users cannot act on "F22 (M5)" or a pinned commit ref; maintainers still need them.

**Cost if wrong.** Low. Wording only; codes are unchanged.

### D150 — `build` checks Python and Go output when the toolchain is present (approved 2026-12-15)

Dated 2026-12-15; pending H-17 to H-20. Python: pyright, mypy and pytest in a cached `uv` environment built from the
generated `pyproject.toml` and a written `requirements-dev.lock`. Go: `go build`, `go vet`, `go test`. Both test
against the shipped Prism. A missing toolchain is a Warning, not a failure.

**Why.** TypeScript output is checked and Python/Go output shipped unchecked; the lock ends the pydantic drift that
also hits Stainless's own SDKs.

**Cost if wrong.** Medium. First builds go online once; `--offline` and the Warning keep builds possible without it.

### D151 — Unsourced shapes: look for evidence first, then write by analogy marked UNCONFIRMED (approved 2026-12-15)

Dated 2026-12-15; pending H-12 to H-16. A time-boxed spike pins new Stainless SDKs (D97 reads) for the shapes no pin
shows; whatever stays unseen is written by analogy with the nearest pinned form and marked UNCONFIRMED in code, on
its F-page and in the support matrix. Amends D103 item 4 for these shapes.

**Why.** Refusing them leaves the most common sample spec unbuildable; guessing without saying so breaks P1's trust.

**Cost if wrong.** Medium. An analogy can differ from Stainless; parity reruns when a pin appears, and a change is a
semver-tracked fix (P2).

### D152 — A support matrix generated from the code (approved 2026-12-15)

Dated 2026-12-15; pending H-11. Each target's refusals come from a registry of rows; a generator writes
`docs/targets/support-matrix.md` from them and CI checks it.

**Why.** Users found the gaps only at build time; a hand-written page would drift.

**Cost if wrong.** Low. A refactor into tables and one generator.

### D153 — One position-aware breaking-change policy for every target (approved 2026-12-15)

Dated 2026-12-15; pending H-22. Writers record each public symbol's position (request, response); one shared policy
judges changes by position; each target keeps only language facts.

**Why.** TypeScript and Python gave different verdicts on the same change; P2 promises one answer.

**Cost if wrong.** Medium. TypeScript's request-side enum additions become additive; a sidecar file joins the output.

### D154 — Fidelity with Stainless output is measured, not yet targeted (approved 2026-12-15)

Dated 2026-12-15; pending H-24. A script measures identical files and lines per target and per file class (generated
API, runtime, scaffolding) on the pinned fixtures; the numbers are published; a threshold is decided once they exist.
Runtime files stay written fresh (M5 standing rule).

**Why.** "6 of 107 files identical" mixed a rewritten runtime with input skew; a per-class number says where parity
stands.

**Cost if wrong.** Low. One script and one page.
