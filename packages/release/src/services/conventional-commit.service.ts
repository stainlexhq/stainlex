import type { GitCommitReaderService, IGitTrailer } from '@stainlex/repo';

import {
  breakingChangeFooterKeys,
  messageReadBatchSize,
} from '../constants/release-commits.constant.js';
import type { IChangelogCommit } from '../interfaces/i-changelog-commit.js';
import type { IConventionalCommit } from '../interfaces/i-conventional-commit.js';
import { readChangedDefaults } from './changed-defaults.function.js';

/** The first line: `type(scope)!: description`. The colon is followed by the one space the spec requires. */
const headerPattern = /^([A-Za-z]+)(?:\(([^()\r\n]+)\))?(!)?: (\S.*)$/;

/** A footer's first line: `Key: value` or `Key #value`, the key a hyphenated word or `BREAKING CHANGE`. */
const footerPattern = /^(BREAKING CHANGE|[A-Za-z][A-Za-z0-9-]*)(?:: | #)(.*)$/;

/** A footer's key and its separator, so the value of `Refs #12` keeps its `#`. */
const footerSeparatorPattern = /^(BREAKING CHANGE|[A-Za-z][A-Za-z0-9-]*)(: | (?=#))/;

/** A paragraph that opens a breaking-change footer, wherever it sits after the subject. */
const breakingFooterPattern = /^BREAKING[ -]CHANGE: /;

/**
 * Reads commit messages as Conventional Commits and lists the ones a release covers (F38).
 *
 * @remarks
 * A message that is not a Conventional Commit, a merge commit or a plain `Update README`, is
 * skipped: it neither bumps a version nor reaches the changelog. Whether release-please treats
 * `Revert "..."` messages specially is UNCONFIRMED (its commit parser is not pinned); they are
 * skipped here too.
 */
export class ConventionalCommitService {
  /**
   * @param commits - reads each commit's message and lists the commits a release covers.
   */
  constructor(private readonly commits: GitCommitReaderService) {}

  /**
   * Reads one commit message.
   *
   * @param message - the whole message: subject, body and footers.
   * @returns the commit, or `null` when the first line is not `type(scope)!: description`.
   * @remarks
   * Footers follow the Conventional Commits specification: after the body, each is `Key: value` or
   * `Key #value`, and a value runs on, across blank lines, until the next footer. The footer block
   * starts at the first paragraph after the subject that opens a `BREAKING CHANGE` or
   * `BREAKING-CHANGE` footer, so a `Signed-off-by` or `Co-authored-by` paragraph after it cannot hide
   * it. Without one it is the run of last paragraphs that each begin with a footer, so prose that
   * merely contains a colon is not a footer. The type is lower-cased, which is UNCONFIRMED (release-please's commit parser is not pinned). A `!` before the colon or a breaking footer marks the
   * commit breaking. A value's continuation lines are joined to it with `\n`, blank lines dropped.
   */
  parseMessage(message: string): IConventionalCommit | null {
    const lines = message.split(/\r?\n/);
    const header = headerPattern.exec(lines[0] ?? '');
    if (header === null) {
      return null;
    }
    const [, type = '', scope, bang, description = ''] = header;
    const footers = this.readFooters(lines);
    const hasBreakingFooter = footers.some((footer) =>
      breakingChangeFooterKeys.includes(footer.key),
    );
    const changedDefaults = readChangedDefaults(lines);
    return {
      ...(changedDefaults.length === 0 ? {} : { changedDefaults }),
      type: type.toLowerCase(),
      scope: scope ?? null,
      isBreaking: bang !== undefined || hasBreakingFooter,
      description,
      footers,
    };
  }

  /**
   * Lists the Conventional Commits a release covers.
   *
   * @param repositoryPath - the SDK repository's working directory.
   * @param tip - the newest end of the history, usually `next`.
   * @param base - the last release's tag (`v<manifest version>`), or any revision; it and its
   *   ancestors are left out.
   * @returns the commits that parse, oldest first, each once, each with its full hash (which the
   *   changelog links).
   * @throws RevisionNotFoundException when `tip` or `base` is not in the repository.
   * @throws GitCommandFailedException when git cannot run, or a message or list is too long to read.
   * @remarks
   * The history is the first-parent chain plus, for each merge on it, the commits the merge brought
   * in (reachable from its other parents and not from its first). A merge into `next` of `generated`,
   * of a conflict-review branch or of a pull request therefore counts its commits, once, and the
   * merge commit itself is skipped unless its subject is conventional. A new SDK has no manifest and
   * no tag, and its first version needs no commits (`VersionRulesService.resolveNextVersion`).
   */
  async listCommitsSince(
    repositoryPath: string,
    tip: string,
    base: string,
  ): Promise<readonly IChangelogCommit[]> {
    const hashes = await this.commits.listCommitsIncludingMerged(repositoryPath, tip, base);
    const parsed: IChangelogCommit[] = [];
    let batchStart = 0;
    for await (const messages of this.readMessageBatches(repositoryPath, hashes)) {
      messages.forEach((message, index) => {
        const commit = this.parseMessage(message);
        const sha = hashes[batchStart + index];
        if (commit !== null && sha !== undefined) {
          parsed.push({ ...commit, sha });
        }
      });
      batchStart += messages.length;
    }
    return parsed;
  }

  /**
   * Reads the messages of some commits, one batch at a time, so a long history never has more than
   * {@link messageReadBatchSize} git processes alive at once.
   *
   * @param repositoryPath - the repository's working directory.
   * @param hashes - the commits, oldest first.
   * @yields each batch's messages, in the order of `hashes`.
   */
  private async *readMessageBatches(
    repositoryPath: string,
    hashes: readonly string[],
  ): AsyncGenerator<string[]> {
    for (let start = 0; start < hashes.length; start += messageReadBatchSize) {
      yield Promise.all(
        hashes
          .slice(start, start + messageReadBatchSize)
          .map((hash) => this.commits.readCommitMessage(repositoryPath, hash)),
      );
    }
  }

  /**
   * Reads a message's footers.
   *
   * @param lines - the message's lines, the subject first.
   * @returns the footers in order; empty when the message has none.
   */
  private readFooters(lines: readonly string[]): IGitTrailer[] {
    const paragraphs = this.splitParagraphs(lines.slice(1));
    const breakingIndex = paragraphs.findIndex((paragraph) =>
      breakingFooterPattern.test(paragraph[0] ?? ''),
    );
    let blockStart = breakingIndex;
    if (blockStart === -1) {
      blockStart = paragraphs.length;
      while (blockStart > 0 && footerPattern.test(paragraphs[blockStart - 1]?.[0] ?? '')) {
        blockStart -= 1;
      }
    }
    return paragraphs
      .slice(blockStart)
      .flat()
      .reduce<IGitTrailer[]>((footers, line) => this.addFooterLine(footers, line), []);
  }

  /**
   * Splits the lines after the subject into paragraphs.
   *
   * @param lines - the lines after the subject.
   * @returns the paragraphs, blank lines dropped.
   */
  private splitParagraphs(lines: readonly string[]): string[][] {
    const paragraphs: string[][] = [];
    let isInParagraph = false;
    for (const line of lines) {
      if (line.trim() === '') {
        isInParagraph = false;
      } else if (isInParagraph) {
        paragraphs.at(-1)?.push(line);
      } else {
        paragraphs.push([line]);
        isInParagraph = true;
      }
    }
    return paragraphs;
  }

  /**
   * Adds one footer line: a new footer when it opens one, else a continuation of the last.
   *
   * @param footers - the footers so far.
   * @param line - the next line of the footer block.
   * @returns the footers with the line added.
   */
  private addFooterLine(footers: readonly IGitTrailer[], line: string): IGitTrailer[] {
    const separator = footerSeparatorPattern.exec(line);
    const last = footers.at(-1);
    if (separator !== null) {
      return [
        ...footers,
        { key: separator[1] ?? '', value: line.slice(separator[0].length).trim() },
      ];
    }
    if (last === undefined) {
      return [...footers];
    }
    return [...footers.slice(0, -1), { key: last.key, value: `${last.value}\n${line.trim()}` }];
  }
}
