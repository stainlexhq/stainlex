---
id: F7
title: Models and naming dated notes
status: notes
area: core
phase: 2
depends_on: [F7]
stainless_keys: []
---

# Models and naming: dated notes (M5c task 494)

Dated notes moved out of [Models, naming and normalisation](f07-models-and-naming.md) to keep that page under the 400-line budget. Front matter and `stainless_keys` stay on the main page.

**2026-11-12 (M5c task 494): resource class names in the type-name scope, and the union-merge Note.**
- **Class clashes.** Each resource's class name is claimed in its parent's family and the SDK-wide set
  before any method is mapped, so an inferred method type name or a V2 shared name that equals one is
  numbered with `Name/Collision`. A declared model is named before the tree exists, so it is renamed: one
  named like a class in its two families (`resolveTypeNameFamilies`; `$shared` against the top level) takes
  the next free `<name><n>` from 2, with `Name/Collision` at its config key, and the class keeps its name.
  Without it, a model `Cards` in `accounts` beside `accounts.cards` fails at `tsc`. Same-named
  sub-resources under different parents never clash. Every configured resource counts, whatever target
  excludes it. UNCONFIRMED (D38): no pinned SDK shows the clash, so the direction and scope are stainlex's.
- **The union-merge Note.** Normalizer V1 merges a `$ref`'d union into the union that names it, so its own
  `x-stainless-naming` has no type at that use. It is `Config/NotYetHonoured` only when no direct use
  carries it: carriers are counted as the build walks and reported at its end, so the order of uses does
  not matter. The variant's own overrides, beside its `$ref`, are still reported at the entry.

**2027-01-01 (F46): a model named like a sub-resource class of its own resource keeps its name.** hypeman-ts and hypeman-go both keep
`SnapshotSchedule` beside `instances.snapshot_schedule` (H-M7 7), so task 494's rename no longer covers that clash, and it raises no
`Name/Collision`. It is still renamed when another resource has the class name of the model's resource. The other clashes are unchanged.
See [F21](f21-typescript.md), the note of this date.
