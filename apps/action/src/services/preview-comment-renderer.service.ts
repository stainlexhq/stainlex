import { describeDefaultChange } from '@stainlex/core';
import type { IDiagnostic } from '@stainlex/diagnostics';
import type { IReviewComment, IReviewRequestHost } from '@stainlex/repo';

import {
  commentBodyBudget,
  forgeCommentMaxLength,
  installHints,
  maxCommitMessageLength,
  maxInlineLength,
  maxListedEntries,
  omissionNoticeReserve,
  previewCommentMarker,
  summaryBudget,
  summaryTruncatedNotice,
} from '../constants/preview-comment-markdown.constant.js';
import { PreviewArtefactKind } from '../enums/preview-artefact-kind.enum.js';
import type { ICommitMessageBlock } from '../interfaces/i-commit-message-block.js';
import type { IPreviewArtefact } from '../interfaces/i-preview-artefact.js';
import type { IPreviewComment } from '../interfaces/i-preview-comment.js';
import type { IPreviewTarget } from '../interfaces/i-preview-target.js';
import type { CommitMessageBlockService } from './commit-message-block.service.js';

/**
 * Renders `preview-comment.json` as the one pull-request comment, and upserts it (F40, M6 task 588).
 *
 * @remarks
 * - The layout is stainlex's own (UNCONFIRMED). F40 and the preview-builds blog
 *   (https://www.stainless.com/blog/ship-api-changes-without-breaking-sdks-preview-builds-show-you-exactly-what-will-happen/,
 *   retrieved 2026-11-15) name what the comment shows (a per-target result, diagnostics, the SDK
 *   diff, breaking changes, install instructions and an editable commit message per SDK) and no byte
 *   layout.
 * - The document comes from a build of the pull request's own code, which may be a fork's, so every
 *   string in it is put in an inline code span on one line: it cannot start a block, link a mention
 *   or forge an editable block. Only the commit messages are free text, and they sit in fences
 *   `CommitMessageBlockService` makes unbreakable.
 * - Size is bounded below `commentBodyBudget` however large the document is, so `upsert` never
 *   fails on the forge's size limit: each string is cut to `maxInlineLength`, each list shows at most
 *   `maxListedEntries` entries, the summary stops at `summaryBudget` between lines, and the commit
 *   messages get the rest. A commit message is shown whole or left out with a visible line, never
 *   cut, so an editable block can never hold half a message or lose its closing fence.
 * - The output is a pure function of the document (P3): no time, no ordering the document did not
 *   already fix.
 */
export class PreviewCommentRendererService {
  /**
   * @param commitMessageBlockService - writes the editable blocks, and is what `merge` reads back.
   */
  constructor(private readonly commitMessageBlockService: CommitMessageBlockService) {}

  /**
   * Creates the preview comment, or replaces its body in place.
   *
   * @param host - the forge's review-request host.
   * @param requestId - the pull request's identifier.
   * @param comment - the document to render.
   * @returns the comment as the host now holds it; a pull request holds exactly one, however often
   *   this runs, because the host finds it by `previewCommentMarker`.
   */
  upsert(
    host: IReviewRequestHost,
    requestId: string,
    comment: IPreviewComment,
  ): Promise<IReviewComment> {
    return host.upsertComment(requestId, previewCommentMarker, this.render(comment));
  }

  /**
   * Renders the comment's Markdown, without the marker line the host adds.
   *
   * @param comment - the document to render.
   * @returns LF-only Markdown ending in one newline.
   */
  render(comment: IPreviewComment): string {
    const summary = this.limitSummary(
      [
        `# stainlex preview\n\nPreview of ${this.inline(comment.headRef)} against ${this.inline(comment.base)}.`,
        this.renderTargets(comment.targets),
        this.renderDiagnostics(comment),
        this.renderSdkDiff(comment),
        this.renderBreaking(comment),
      ].join('\n\n'),
    );
    const remaining = commentBodyBudget - this.sizeOf(summary) - '\n\n\n'.length;
    return `${summary}\n\n${this.renderCommitMessages(comment, remaining)}\n`;
  }

  /**
   * Keeps the summary within `summaryBudget`, cutting only between lines.
   *
   * @param summary - the summary's Markdown, which holds no fence, so a line cut is a clean cut.
   * @returns the summary, or its leading lines and `summaryTruncatedNotice`.
   */
  private limitSummary(summary: string): string {
    if (this.sizeOf(summary) <= summaryBudget) {
      return summary;
    }
    const kept: string[] = [];
    let used = this.sizeOf(summaryTruncatedNotice);
    for (const line of summary.split('\n')) {
      used += this.sizeOf(line) + 1;
      if (used > summaryBudget) {
        break;
      }
      kept.push(line);
    }
    return [...kept, '', summaryTruncatedNotice].join('\n');
  }

  /**
   * Measures text the way the budget counts it.
   *
   * @param text - any text.
   * @returns its size in UTF-8 bytes.
   */
  private sizeOf(text: string): number {
    return Buffer.byteLength(text, 'utf8');
  }

  /**
   * Renders one line per target: what was packed and how to install it.
   *
   * @param targets - the target blocks.
   * @returns the section.
   */
  private renderTargets(targets: readonly IPreviewTarget[]): string {
    const lines = this.listLimited(
      targets.map(
        ({ target, artefact }) => `${this.inline(target)}: ${this.describeArtefact(artefact)}`,
      ),
    );
    return ['## SDK targets', ...(lines.length === 0 ? ['No target was built.'] : lines)].join(
      '\n',
    );
  }

  /**
   * Describes a packed artefact, or says it could not be packed.
   *
   * @param artefact - the packaged preview, or `null`.
   * @returns the text after the target name.
   */
  private describeArtefact(artefact: IPreviewArtefact | null): string {
    if (artefact === null) {
      return 'not packed (see the action log for the reason)';
    }
    const hint = installHints[artefact.kind];
    if (artefact.kind === PreviewArtefactKind.goModuleCommit) {
      return `commit ${this.inline(artefact.commit ?? '')} on ${this.inline(artefact.branch ?? '')}; ${hint}`;
    }
    return `${artefact.files.map((file) => this.inline(file)).join(', ')}; ${hint}`;
  }

  /**
   * Renders the diagnostics the change introduced and fixed.
   *
   * @param comment - the document.
   * @returns the section.
   */
  private renderDiagnostics({ diagnostics }: IPreviewComment): string {
    return [
      '## Diagnostics',
      `Introduced: ${String(diagnostics.introduced.length)}. Fixed: ${String(diagnostics.fixed.length)}.`,
      ...this.listLimited(diagnostics.introduced.map((entry) => this.describeDiagnostic(entry))),
      ...this.listLimited(
        diagnostics.fixed.map((entry) => `fixed: ${this.describeDiagnostic(entry)}`),
      ),
    ].join('\n');
  }

  /**
   * Renders the SDK-model diff and each target's surface changes.
   *
   * @param comment - the document.
   * @returns the section.
   */
  private renderSdkDiff({ breaking }: IPreviewComment): string {
    const { modelDiff, targets } = breaking;
    const entries = [
      // First, so that the limit of the list never hides one: nothing else tells of it (D273).
      ...modelDiff.changedDefaults.map(
        (change) => `changed default ${this.inline(describeDefaultChange(change))}`,
      ),
      ...modelDiff.addedMethods.map(({ methodKey }) => `added ${this.inline(methodKey)}`),
      ...modelDiff.removedMethods.map(({ methodKey }) => `removed ${this.inline(methodKey)}`),
      ...modelDiff.changedMethods.map(
        ({ methodKey, changedFields }) =>
          `changed ${this.inline(methodKey)} (${changedFields.map((field) => this.inline(field)).join(', ')})`,
      ),
      ...targets.flatMap(({ target, changes }) =>
        changes.map(
          ({ kind, path, verdict }) =>
            `${this.inline(target)} ${kind} ${this.inline(path)}: ${verdict}`,
        ),
      ),
    ];
    return [
      '## SDK diff',
      ...(entries.length === 0 ? ['No change.'] : this.listLimited(entries)),
    ].join('\n');
  }

  /**
   * Renders the breaking changes and the acknowledged ones.
   *
   * @param comment - the document.
   * @returns the section.
   */
  private renderBreaking({ breaking }: IPreviewComment): string {
    return [
      '## Breaking changes',
      breaking.isFailing ? 'The diff fails the configured threshold.' : 'The diff passes.',
      `Acknowledged breaks: ${String(breaking.acknowledged.length)}.`,
      ...this.listLimited(breaking.diagnostics.map((entry) => this.describeDiagnostic(entry))),
    ].join('\n');
  }

  /**
   * Renders the editable commit-message blocks.
   *
   * A block is shown whole or not at all: a message over `maxCommitMessageLength`, a block that does
   * not fit the budget, and every target past `maxListedEntries` are left out, and a line says how
   * many, so a cut message is never mistaken for the real one.
   *
   * @param comment - the document.
   * @param budget - the bytes this section may use.
   * @returns the section: the one shared block, or one block per target that has a message.
   */
  private renderCommitMessages(comment: IPreviewComment, budget: number): string {
    const candidates = this.collectMessages(comment);
    const intro = [
      '## Commit message',
      'Edit a block below before merging: the merge uses the message as it stands here.',
    ];
    const shown = this.fitBlocks(
      candidates,
      budget - this.sizeOf(intro.join('\n\n')) - omissionNoticeReserve,
    );
    const omitted = candidates.length - shown.length;
    const notice =
      omitted === 0
        ? []
        : [
            `_${String(omitted)} commit message(s) are not shown here: over the comment size limit (${String(forgeCommentMaxLength)} characters)._`,
          ];
    return [...intro, ...shown, ...notice].join('\n\n');
  }

  /**
   * Lists the messages the comment would show: the one shared message, or each target's own.
   *
   * @param comment - the document.
   * @returns one candidate per message, in target order.
   */
  private collectMessages({ commitMessage, targets }: IPreviewComment): ICommitMessageBlock[] {
    if (commitMessage !== null) {
      return [{ target: null, message: commitMessage }];
    }
    const candidates: ICommitMessageBlock[] = [];
    for (const { target, commitMessage: message } of targets) {
      if (message !== null) {
        candidates.push({ target, message });
      }
    }
    return candidates;
  }

  /**
   * Renders the blocks that fit, whole.
   *
   * @param candidates - the messages, in order.
   * @param budget - the bytes the blocks may use.
   * @returns the rendered blocks; a candidate over `maxCommitMessageLength`, past
   *   `maxListedEntries` or too big for what is left is skipped.
   */
  private fitBlocks(candidates: readonly ICommitMessageBlock[], budget: number): string[] {
    const shown: string[] = [];
    let used = 0;
    for (const candidate of candidates.slice(0, maxListedEntries)) {
      const text = this.renderBlock(candidate);
      const size = this.sizeOf(text) + '\n\n'.length;
      if (candidate.message.length <= maxCommitMessageLength && used + size <= budget) {
        used += size;
        shown.push(text);
      }
    }
    return shown;
  }

  /**
   * Renders one editable block, headed by its target.
   *
   * @param block - the target and its message.
   * @returns the heading, when the block is one target's, and the fenced block.
   */
  private renderBlock({ target, message }: ICommitMessageBlock): string {
    const block = this.commitMessageBlockService.writeBlock(target, message);
    return target === null ? block : `${this.inline(target)}\n\n${block}`;
  }

  /**
   * Describes one diagnostic on one line.
   *
   * @param diagnostic - the finding.
   * @returns severity, code, message and, when it has one, the place.
   */
  private describeDiagnostic({ severity, code, message, location }: IDiagnostic): string {
    const { spec, config, surface } = location;
    const place = spec?.jsonPointer ?? config?.keyPath ?? surface?.symbol ?? null;
    const placePart = place === null ? '' : ` at ${this.inline(place)}`;
    return `${severity} ${this.inline(code)} ${this.inline(message)}${placePart}`;
  }

  /**
   * Turns entries into bullets, at most `maxListedEntries`, and counts the rest.
   *
   * @param entries - one line each.
   * @returns the bullet lines.
   */
  private listLimited(entries: readonly string[]): string[] {
    const shown = entries.slice(0, maxListedEntries).map((entry) => `- ${entry}`);
    const hidden = entries.length - shown.length;
    return hidden > 0 ? [...shown, `- ...and ${String(hidden)} more`] : shown;
  }

  /**
   * Puts untrusted text in a one-line inline code span.
   *
   * @param text - any text.
   * @returns the code span, whose delimiter is longer than any backtick run in the text.
   */
  private inline(text: string): string {
    const collapsed = text.replace(/\s+/g, ' ').trim();
    const characters = [...collapsed];
    const flat =
      characters.length > maxInlineLength
        ? `${characters.slice(0, maxInlineLength - 1).join('')}…`
        : collapsed;
    const longestRun = Math.max(0, ...(flat.match(/`+/g) ?? []).map((run) => run.length));
    const fence = '`'.repeat(longestRun + 1);
    const padding = flat.startsWith('`') || flat.endsWith('`') ? ' ' : '';
    return `${fence}${padding}${flat}${padding}${fence}`;
  }
}
