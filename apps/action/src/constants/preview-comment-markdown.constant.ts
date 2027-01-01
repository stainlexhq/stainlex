import { PreviewArtefactKind } from '../enums/preview-artefact-kind.enum.js';

/**
 * How to install each kind of preview artefact, once downloaded from the workflow run's artefacts.
 * The wording is stainlex's own (UNCONFIRMED); the commands are the package managers' own. A Go module is
 * installed from its directory: the preview pushes nothing, so no proxy or forge knows its commit.
 */
export const installHints: Readonly<Record<PreviewArtefactKind, string>> = {
  [PreviewArtefactKind.npmTarball]: 'install with `npm install <file>`',
  [PreviewArtefactKind.pythonDistribution]: 'install the wheel with `pip install <file>`',
  [PreviewArtefactKind.goModuleCommit]:
    'install with `go mod edit -replace <module>=<directory>`, then `go get <module>`',
};

/**
 * The marker that names the preview comment across runs: `IReviewRequestHost.upsertComment` finds
 * the one comment by it and replaces its body in place, so a pull request holds one preview comment
 * however often the action runs (F40: "updated in place on every push").
 */
export const previewCommentMarker = 'stainlex:preview';

/**
 * The text after `<!-- ` that opens an editable commit-message block. The whole line is
 * `<!-- stainlex:commit-message -->` for the one message every SDK shares and
 * `<!-- stainlex:commit-message target=<encoded target> -->` for one SDK's message; the fenced
 * `text` block on the next line holds the message.
 *
 * @remarks
 * The comment format is stainlex's own (UNCONFIRMED). It follows what the preview-builds blog
 * (https://www.stainless.com/blog/ship-api-changes-without-breaking-sdks-preview-builds-show-you-exactly-what-will-happen/,
 * retrieved 2026-11-15) says a Stainless preview comment does, a commit message per SDK that the
 * reader edits in the comment; the blog gives no byte layout, so the marker line and fence are this
 * project's choice.
 */
export const commitMessageBlockMarker = 'stainlex:commit-message';

/** The fewest backticks in a fence; a message that contains a longer run is fenced with one more. */
export const minimumFenceLength = 3;

/** The fence's info string, so GitHub renders the message verbatim and offers a copy button. */
export const commitMessageFenceInfo = 'text';

/** The most entries a comment lists under one heading before it says how many more there are. */
export const maxListedEntries = 25;

/**
 * GitHub's limit on a comment's body: 65,536 characters (the REST API's "create an issue comment"
 * reference; UNCONFIRMED, not a pinned read). A longer body is refused with a 422. GitLab's is far
 * higher, so the lower one binds both forges.
 */
export const forgeCommentMaxLength = 65_536;

/**
 * What the rendered body may use. The limit less a reserve for the marker line the host puts first.
 * Sizes are counted in UTF-8 bytes, which are never fewer than characters, so the bound holds
 * whichever unit the forge counts in.
 */
export const commentBodyBudget = forgeCommentMaxLength - 256;

/**
 * The most bytes of `preview-comment.json` the privileged comment job reads (F40 "Safety", M6 task
 * 589): sixteen times the forge's comment limit, 1 MiB. A stainlex choice.
 *
 * @remarks
 * The renderer bounds the body below `commentBodyBudget` whatever the document holds, so the cap
 * protects the job, not the forge: a fork's build cannot make it parse an unbounded file. Sixteen
 * comments' worth leaves room for every string the renderer cuts or lists past `maxListedEntries`;
 * F41's whole result for a one-endpoint change is about 6 KB (`test/fixtures/breaking/`). A larger
 * document is refused, never cut.
 */
export const previewDocumentMaxBytes = 16 * forgeCommentMaxLength;

/** The most of the budget the summary (everything above the commit messages) may use. */
export const summaryBudget = 30_000;

/** The room kept for the line that says commit messages were left out. */
export const omissionNoticeReserve = 400;

/** The longest commit message the comment shows; a longer one is left out whole, never cut. */
export const maxCommitMessageLength = 5_000;

/** The longest untrusted string shown in one code span; a longer one ends in an ellipsis. */
export const maxInlineLength = 300;

/** Said when the summary is cut at the budget. */
export const summaryTruncatedNotice =
  '_The rest of this summary is not shown: the comment would exceed the forge size limit._';
