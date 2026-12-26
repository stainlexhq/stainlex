# -*- coding: utf-8 -*-
"""Regenerate wiki/_exports/*.md by concatenating the canonical stainlex wiki pages
(adapted from Amethyst/tools/generate-exports.py)."""
import io, os, re, glob

WIKI = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "wiki"))
OUT = os.path.join(WIKI, "_exports")

BANNER = (
    "> **This file is generated. Do not edit it.**\n"
    "> It is a concatenation of the canonical stainlex wiki pages, produced for sharing outside the\n"
    "> wiki. Edit the source pages instead; this file is overwritten on every regeneration.\n"
    ">\n"
    "> Source pages listed under each heading. Generated from `stainlex/wiki/`.\n"
)


def read(rel):
    """Read a page, strip YAML front-matter, demote headings one level."""
    txt = io.open(os.path.join(WIKI, rel), encoding="utf-8").read()
    if txt.startswith("---"):
        parts = txt.split("---", 2)
        if len(parts) >= 3:
            txt = parts[2]
    lines = []
    in_code = False
    for l in txt.split("\n"):
        if l.startswith("```"):
            in_code = not in_code
        lines.append("#" + l if not in_code and re.match(r"^#{1,5} ", l) else l)
    return "\n".join(lines).strip("\n")


def build(outfile, title, intro, sections):
    parts = ["# " + title, "", intro, "", BANNER, ""]
    for heading, pages in sections:
        parts.append("\n\n---\n")
        parts.append("# " + heading)
        parts.append("")
        for rel in pages:
            parts.append("<!-- source: %s -->" % rel)
            parts.append("")
            parts.append(read(rel))
            parts.append("")
    body = "\n".join(parts)
    io.open(os.path.join(OUT, outfile), "w", encoding="utf-8").write(body + "\n")
    print("%-28s %5d lines" % (outfile, len(body.split("\n"))))


def pages(pattern):
    return [os.path.relpath(p, WIKI).replace("\\", "/")
            for p in sorted(glob.glob(os.path.join(WIKI, pattern)))
            if not p.endswith("index.md")]


build(
    "stainlex_specification.md",
    "stainlex — specification",
    "The complete specification for stainlex, an open-source SDK generator with the full functionality\n"
    "of Stainless and native `stainless.yml` migration: orientation, ten principles, 49 features, the\n"
    "roadmap and the decisions taken.",
    [
        ("Orientation", ["00-orientation/what-we-are-building.md", "00-orientation/why-now.md",
                         "00-orientation/how-stainlex-works.md", "00-orientation/success-metric.md"]),
        ("Design principles", ["01-principles/principles.md"]),
        ("Feature catalogue", ["02-spec/index.md"] + pages("02-spec/f*.md")),
        ("Roadmap", ["05-roadmap/build-order.md", "05-roadmap/success-criteria.md",
                     "05-roadmap/non-goals.md"]),
        ("Decisions", ["06-decisions/build-vs-buy.md", "06-decisions/decision-log.md",
                       "06-decisions/open-questions.md"]),
        ("Glossary", ["00-orientation/glossary.md"]),
    ])

build(
    "stainless_reference.md",
    "Stainless — everything it provided",
    "A complete, paraphrased reference of the Stainless SDK generator's features, captured 2026-10-28\n"
    "after its hosted service began winding down. Every claim cites its source in the page it came from.",
    [
        ("Reference", pages("03-stainless-reference/*.md")),
        ("Targets", pages("03-stainless-reference/targets/*.md")),
    ])

build(
    "stainless_migration.md",
    "Migrating from Stainless to stainlex",
    "How a Stainless customer moves to stainlex with zero breaking changes for their users.",
    [
        ("Migration", ["04-migration/index.md"] + pages("04-migration/*.md")),
    ])
