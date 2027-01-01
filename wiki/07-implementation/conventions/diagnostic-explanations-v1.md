---
title: Explanations of diagnostics (v1)
---

# Explanations of diagnostics

One file for each code, in `packages/diagnostics/explanations/`: `Endpoint/NotFound` is `Endpoint/NotFound.yml`. The
website shows it on the page of the code. Copy a file from there and replace its text. Keep the keys in this order.

| Key | What it holds |
|---|---|
| `whatHappened` | One or two sentences |
| `causes` | A list, the most common first |
| `example.broken` | `command`, and `files` by name: a small, complete input that raises the code |
| `example.message` | The real message. Write `…` for a part that differs from run to run, such as a folder |
| `example.fixed` | `command`, `files` or both: only what changes, each file in full |
| `example.provenBy` | Only when the example can't be run, see below |
| `ignoring` | When it may be ignored, and what happens then |
| `related` | Other codes, each with the difference |

Text is one paragraph with `>-`. The only Markdown in it is `` `code` ``.

## The test
`pnpm vitest run --project unit diagnostic-explanations -t Endpoint/NotFound` (without `-t`: all files)

It runs the commands in an empty folder. The broken example must give your code with your message, and no other
warning or error. The fixed one must give no warning or error at all. Notes are allowed in both.

- **Found by lint** (most codes): `command: stainlex lint`.
- **`Monitor/*`:** `command: stainlex monitor run --no-notify`, with a check such as `monitors/pets.monitor.yml`. No
  request leaves the test, so the check itself fails. Only the diagnostics count.
- **Needs git, GitHub, a registry, a download or a built SDK** (`Repo/*`, `Action/*`, `Release/*`, `Adoption/*`): write
  the example as the reader would see it, and name the spec that raises the code: `provenBy: packages/…/x.spec.ts`. That
  spec must contain the code and the message, word for word apart from `…`. If the message is missing there, add it to
  an assertion. Nothing runs the example then, so try it by hand where you can.

## The tone
Write for somebody who pasted the error into Google. Short, plain sentences, no introduction, no advertising, at least
150 words. Say only what you saw in the code, a spec or the wiki, or tried yourself. Use your own words: take nothing
from the docs of Stainless. No names from our plans, such as F6 or D38.
