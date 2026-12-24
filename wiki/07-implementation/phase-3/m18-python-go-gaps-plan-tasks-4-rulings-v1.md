---
title: M18 Python and Go gaps plan, tasks 4 rulings (v1) — pagination rulings PG-1 to PG-9
version: 1
status: ruled 2026-12-23 (task 1380), moved out of tasks 4 on 2026-12-24 (task 1399) to keep that page under its budget
milestone: M18
---

# M18 Python and Go gaps plan, tasks 4 — pagination rulings (PG-1 to PG-9)

Moved verbatim from §4 of [tasks 4](m18-python-go-gaps-plan-tasks-4-v1.md). The compositions these rulings
left UNCONFIRMED are numbered U-21 to U-49 in the
[register](m18-python-go-gaps-design-appendix-v1.md) §B.

## Decisions (ruled 2026-12-23)

The maintainer ruled every row option (a), the recommendation, on 2026-12-23. The table keeps the question and
the options for the record.

| # | Question | Options | Ruled |
|---|---|---|---|
| PG-1 | `cursor_url` from a `Link` header: no Python or Go pin shows one | (a) write it by analogy with TypeScript (`rel="next"`), UNCONFIRMED; (b) keep it refused with a row | **(a)**, ruled 2026-12-23: the ruling asks for every option, and the field form is seen in both languages |
| PG-2 | Backward paging (`previous_cursor_id_param`, `previous_cursor_param`) in Go: every Go pin pages forward only (OG, L, SL declares the previous field and never sends it) | (a) write the forward page, the previous parameter a plain method parameter, `f13-backward` a recorded Go divergence; (b) invent backward paging; (c) refuse the scheme | **(a)**, ruled 2026-12-23: it matches what Stainless writes |
| PG-3 | `continue_on_empty_items`: the form is seen in MP, TP, MG, TG, but no config pairs it with the key | (a) write that form, its key marked UNCONFIRMED; (b) keep it refused | **(a)**, ruled 2026-12-23; F13's I1 refusal (no stop field) stays |
| PG-4 | A body-located cursor on Go v2 (MG sends its `BodyCursorPage` cursor in the query; SL (v1) and every Python twin send the body); and a previous cursor in the body in Python (no pin) | (a) v2 `option.WithJSONSet` as SL, UNCONFIRMED on v2; Python `PageInfo(json=…)` for the previous cursor, UNCONFIRMED; (b) copy MG's query form on v2 | **(a)**, ruled 2026-12-23: F13 contract 3 and the Python twin agree; MG's config is not pinned, so its scheme may not be body-located |
| PG-5 | A scheme `description` in Python: no pinned page class has a docstring | (a) accept it and write nothing, as Go does; (b) write a class docstring, UNCONFIRMED; (c) keep it refused | **(a)**, ruled 2026-12-23 |
| PG-6 | `max_per_page` as a response field (F13: effect UNCONFIRMED, docs only) | (a) a plain page field with no behaviour; (b) keep it refused | **(a)**, ruled 2026-12-23 |
| PG-7 | Forms with no pin on one surface or language: Go v1 `cursor_url` and `page_number` with page fields, Go v1 `cursor` with `has_next_page`, Go v2 offset start field, Python `page_number` with the request page and a total | (a) port the seen form into the other shape, UNCONFIRMED, as 1336 did; (b) refuse on that surface | **(a)**, ruled 2026-12-23: the ruling asks for both surfaces |
| PG-8 | Admit OG, openai-go `v2.7.1` (2025-09-29, bot commit, bannered, before the generator switch), though go-observed v1-3 rejected openai-go at the later `e75e3aa` | (a) admit it under the M4 rule; (b) reject it, leaving Go v2 `cursor_id` and `fake_page` UNCONFIRMED | **(a)**, ruled 2026-12-23: the rejection was about the later tree, not the release |
| PG-9 | RG (kernel-go-sdk) has a hand-edited `OffsetPagination` in its bannered file | (a) keep RG as corroboration of its `PageTokenPagination` only; (b) drop it, leaving the v2 header field composed (TG v1 + v2 shape) | **(a)**, ruled 2026-12-23 |
