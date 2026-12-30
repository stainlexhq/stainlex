# -*- coding: utf-8 -*-
"""Verification pass for the stainlex wiki (adapted from Amethyst/tools/verify-wiki.py)."""
import io, os, re, glob, sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
WIKI = os.path.join(ROOT, "wiki")

rel = lambda p: os.path.relpath(p, ROOT).replace("\\", "/")


def is_checked_markdown(path):
    """Whether a markdown file, as a POSIX path relative to the repository, is held to the wiki's rules.

    Markdown under test/ documents a test fixture beside it (the parity check's derivation-log.md), not
    a wiki page, so it is not held to the wiki's link, index and front-matter rules. Nor is markdown in
    an SDK runtime tree (packages/targets/*/runtime/), which ships into SDKs as written (the vendored
    qs's LICENSE.md and README.md), or in the action bundle's copy of that tree (apps/action/dist/), or
    in node_modules. Nor is the agent brain (agent-brain/), a memory store for coding agents with its own
    front-matter and index rules, checked by agent-brain/bin/brain-index. Nor is the CLI's npm README
    (apps/cli/README.md), which ships to npmjs.com as written, so it may carry no front matter. Nor is the
    gitignored output of `pnpm pack:cli` (apps/cli/release/), whose copies of that README and the runtime
    trees exist only on a machine that has packed the CLI. Nor is the root CHANGELOG.md, which release-please
    writes and rewrites on every release, so it carries no front matter and is linked from the Release, not
    from the wiki. Nor is the agent skill (skills/stainlex/SKILL.md), which agents install as written and
    `generate-agent-skill.mjs --check` keeps current.
    """
    parts = path.split("/")
    in_runtime_tree = len(parts) > 3 and parts[:2] == ["packages", "targets"] and parts[3] == "runtime"
    in_action_dist = parts[:3] == ["apps", "action", "dist"]
    is_npm_readme = parts == ["apps", "cli", "README.md"]
    in_pack_output = parts[:3] == ["apps", "cli", "release"]
    is_release_changelog = parts == ["CHANGELOG.md"]
    is_agent_skill = parts == ["skills", "stainlex", "SKILL.md"]
    return ("node_modules" not in parts and parts[0] not in ("test", "agent-brain")
            and not in_runtime_tree and not in_action_dist and not is_npm_readme
            and not in_pack_output and not is_release_changelog and not is_agent_skill)


# `--classify` reads POSIX paths, one per line, from stdin, prints `checked` or `skipped` for each and
# stops (tools/verify-wiki.spec.ts).
if sys.argv[1:2] == ["--classify"]:
    for path in sys.stdin.read().splitlines():
        print("checked" if is_checked_markdown(path) else "skipped")
    sys.exit(0)

# Folders that hold no page of ours and thousands of files: following the links in node_modules took minutes. Hidden
# folders are left out as well: caches, fixtures of other projects, and settings.
UNSEARCHED_FOLDERS = {"node_modules", "dist"}


def list_markdown():
    """Every Markdown file of the checkout, without going into the folders above."""
    for folder, subfolders, files in os.walk(ROOT):
        subfolders[:] = [name for name in subfolders if name not in UNSEARCHED_FOLDERS and not name.startswith(".")]
        yield from (os.path.join(folder, name) for name in files if name.endswith(".md"))


md = sorted(p for p in list_markdown() if is_checked_markdown(rel(p)))
read = lambda p: io.open(p, encoding="utf-8").read()
failures = 0


def header(title):
    print()
    print("=" * 68)
    print(title)
    print("=" * 68)


header("1. LINK INTEGRITY")
broken = []
linked_to = set()
LINK = re.compile(r"\[[^\]]*\]\(([^)]+)\)")
for p in md:
    if "/raw/" in rel(p) or "_exports" in rel(p):
        continue
    txt = re.sub(r"```.*?```", "", read(p), flags=re.S)
    for target in LINK.findall(txt):
        if target.startswith(("http://", "https://", "#", "mailto:")):
            continue
        t = target.split("#")[0]
        if not t:
            continue
        dest = os.path.normpath(os.path.join(os.path.dirname(p), t))
        if os.path.exists(dest):
            linked_to.add(os.path.normpath(dest))
        else:
            broken.append((rel(p), target))
for f, t in broken:
    print("  BROKEN  %s  ->  %s" % (f, t))
print("  %s (%d link targets resolved)" % ("OK" if not broken else "%d BROKEN" % len(broken),
                                          len(linked_to)))
failures += len(broken)

header("2. ORPHAN PAGES (not linked from anywhere)")
orphans = [rel(p) for p in md
           if os.path.normpath(p) not in linked_to and "_exports" not in rel(p)
           and rel(p) not in ("README.md", "CLAUDE.md", "wiki/README.md")]
for o in orphans:
    print("  ORPHAN  " + o)
print("  OK — no orphans" if not orphans else "  %d orphans" % len(orphans))
failures += len(orphans)

header("3. INDEX COMPLETENESS")
missing = []
for folder in sorted({os.path.dirname(p) for p in md}):
    if "_exports" in folder or folder in (ROOT,):
        continue
    idx = os.path.join(folder, "README.md" if folder == WIKI else "index.md")
    if os.path.basename(folder) == "raw":
        idx = os.path.join(os.path.dirname(folder), "index.md")
    if not os.path.exists(idx):
        print("  NO INDEX  " + rel(folder))
        failures += 1
        continue
    itxt = read(idx)
    for p in glob.glob(os.path.join(folder, "*.md")):
        if p != idx and os.path.basename(p) not in itxt:
            missing.append((rel(idx), os.path.basename(p)))
for i, n in missing:
    print("  NOT LISTED  %s  is missing  %s" % (i, n))
print("  OK — every folder index lists every page in it" if not missing else "")
failures += len(missing)

header("4. PAGE BUDGET (~400 lines)")
GENERATED = re.compile(r"<!-- Generated by tools/")  # a generated table cannot be split by hand
over = [(rel(p), len(read(p).split("\n"))) for p in md
        if "/raw/" not in rel(p) and "_exports" not in rel(p)
        and len(read(p).split("\n")) > 400 and not GENERATED.search(read(p))]
for f, n in sorted(over, key=lambda x: -x[1]):
    print("  OVER  %-58s %d lines" % (f, n))
print("  OK — no page over 400 lines" if not over else "")
failures += len(over)

header("5. CONTENT CONSERVATION")
spec = glob.glob(os.path.join(WIKI, "02-spec", "f*.md"))
ids = sorted(int(m.group(1)) for m in
             (re.search(r"^id: F(\d+)", read(f), re.M) for f in spec) if m)
gaps = [n for n in range(1, 51) if n not in ids]
print("  feature pages: %d   ids found: %d   gaps: %s" % (len(spec), len(ids), gaps or "none"))
failures += len(gaps)
pr = read(os.path.join(WIKI, "01-principles", "principles.md"))
print("  principles P1-P10 present: %d" % len(re.findall(r"\*\*P\d+ —", pr)))
sc = read(os.path.join(WIKI, "05-roadmap", "success-criteria.md"))
print("  success criteria: %d" % len(re.findall(r"^\d+\.\s+\*\*", sc, re.M)))
dl = read(os.path.join(WIKI, "06-decisions", "decision-log.md"))
oq = read(os.path.join(WIKI, "06-decisions", "open-questions.md"))
print("  decisions taken: %d   open questions: %d"
      % (len(re.findall(r"^### D\d", dl, re.M)), len(re.findall(r"^### Q\d", oq, re.M))))

header("6. FRONT-MATTER")
nofm = [rel(p) for p in md
        if "/raw/" not in rel(p) and "_exports" not in rel(p)
        and not read(p).startswith("---")
        and rel(p) not in ("README.md", "CLAUDE.md", "CONTRIBUTING.md", "SECURITY.md")]
print("  pages without front-matter: %s" % (nofm or "none"))
failures += len(nofm)
for f in spec:
    t = read(f)
    for k in ("id", "title", "status", "area", "phase", "depends_on", "stainless_keys"):
        if not re.search(r"^%s:" % k, t, re.M):
            print("  MISSING %s in %s" % (k, os.path.basename(f)))
            failures += 1

header("7. MIGRATION KEY COVERAGE AND OWNERSHIP")
# Every reference key/extension has exactly one key-mapping row; the reference "owner" cell, the
# mapping's owner and the one F-page that lists the key in `stainless_keys` must all agree.
def table_rows(path):
    for line in read(path).split("\n"):
        m = re.match(r"^\|\s*`([^`]+)`", line)
        if m:
            yield m.group(1), [c.strip() for c in re.split(r"(?<!\\)\|", line.strip().strip("|"))]


def owners_in(cell):
    return sorted(set(re.findall(r"\bF(\d+)\b", cell)), key=int)


ref = {}
for p in glob.glob(os.path.join(WIKI, "03-stainless-reference", "config-reference*.md")):
    for k, cells in table_rows(p):
        if len(cells) >= 6:
            ref.setdefault(k, []).append(owners_in(cells[-1]))
for k, cells in table_rows(os.path.join(WIKI, "03-stainless-reference", "openapi-extensions.md")):
    if k.startswith("x-stainless") and len(cells) >= 5:
        ref.setdefault(k, []).append(owners_in(cells[-1]))
mapping = {}
for p in glob.glob(os.path.join(WIKI, "04-migration", "key-mapping-*.md")):
    for k, cells in table_rows(p):
        if len(cells) >= 5:
            mapping.setdefault(k, []).append(owners_in(cells[2]))
claims = {}
for f in spec:
    t = read(f)
    fid = re.search(r"^id: F(\d+)", t, re.M).group(1)
    m = re.search(r"^stainless_keys:\s*\[(.*?)\]\s*$", t, re.M | re.S)
    body = m.group(1) if m else ""
    for a, b, c in re.findall(r"\"([^\"]*)\"|'([^']*)'|([^,\s][^,]*)", body):
        k = (a or b or c).strip()
        if k:
            claims.setdefault(k, []).append(fid)
# `stainlex_keys` is optional: keys only stainlex honours, each owned by one page and none equal to a
# `stainless_keys` pattern (design D181).
stainlex_claims = {}
for f in spec:
    t = read(f)
    fid = re.search(r"^id: F(\d+)", t, re.M).group(1)
    m = re.search(r"^stainlex_keys:\s*\[(.*?)\]\s*$", t, re.M | re.S)
    body = m.group(1) if m else ""
    for a, b, c in re.findall(r"\"([^\"]*)\"|'([^']*)'|([^,\s][^,]*)", body):
        k = (a or b or c).strip()
        if k:
            stainlex_claims.setdefault(k, []).append(fid)
STAINLEX_ADDITIONS = {".stainless/workspace.json", "stainless-workspace.json"}
problems = []
for k in sorted(set(ref) - set(mapping)):
    problems.append("NO MAPPING ROW      " + k)
for k, rows in sorted(mapping.items()):
    if len(rows) > 1:
        problems.append("DUPLICATE ROW       " + k)
    owner = rows[0]
    for ro in ref.get(k, []):
        if ro != owner:
            problems.append("REFERENCE OWNER     %s  mapping=F%s reference=F%s" % (k, owner, ro))
    if claims.get(k, []) != owner:
        problems.append("F-PAGE CLAIM        %s  mapping=F%s stainless_keys=F%s" % (k, owner, claims.get(k, [])))
for k in sorted(set(claims) - set(mapping) - STAINLEX_ADDITIONS):
    problems.append("CLAIM WITHOUT ROW   %s  F%s" % (k, claims[k]))
for k, owners in sorted(stainlex_claims.items()):
    if len(owners) > 1:
        problems.append("STAINLEX KEY OWNERS %s  F%s" % (k, owners))
    if k in claims:
        problems.append("STAINLEX = STAINLESS %s  stainlex=F%s stainless=F%s" % (k, owners, claims[k]))
print("  reference keys+extensions: %d   mapping rows: %d   claimed keys: %d"
      % (len(ref), len(mapping), len(claims)))
for line in problems:
    print("  " + line)
print("  OK — every key has one row and exactly one owning F-page" if not problems else "")
failures += len(problems)

header("8. TOTALS")
pages = [p for p in md if "_exports" not in rel(p)]
print("  markdown pages (excl. exports): %d" % len(pages))
print("  total lines: %d" % sum(len(read(p).split("\n")) for p in pages))
print()
print("RESULT: %s" % ("PASS" if failures == 0 else "%d problem(s)" % failures))
raise SystemExit(1 if failures else 0)
