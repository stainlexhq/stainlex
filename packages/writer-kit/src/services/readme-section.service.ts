/**
 * A chain of names on the client, up to the arguments: `client.accounts.create`, `client.accounts().create`,
 * `$client->accounts->create`. A chain may go on over the next line.
 */
const clientCallPattern = /client((?:\s*(?:\.|->)[\p{L}\p{N}_]+(?:\(\))?)+)/giu;

/** The steps of a chain that change how a method answers, not which method is called. */
const wrapperNamePattern = /^with_?(?:raw|streaming)_?response$/iu;

/** The start or the end of a fenced code block. */
const fencePattern = /^ {0,3}(`{3,}|~{3,})/u;

/** A Markdown heading of any level. */
const headingPattern = /^ {0,3}#{1,6}(?:\s|$)/u;

/**
 * Finds the client calls in a README, and leaves out the sections that make some of them (F31, U-3).
 */
export class ReadmeSectionService {
  /**
   * Lists the calls made on the client in a text, in any language that writes them as a chain of names.
   *
   * @param text - code, or Markdown with code in it.
   * @returns each call as its names after the client, such as `accounts.create`, in order of appearance.
   */
  listClientCalls(text: string): string[] {
    return [...text.matchAll(clientCallPattern)].map(([, chain = '']) =>
      chain
        .split(/\s*(?:\.|->)/u)
        .map((name) => name.replace('()', ''))
        .filter((name) => name !== '' && !wrapperNamePattern.test(name))
        .join('.'),
    );
  }

  /**
   * Leaves out every section with one of the given calls in it. A section is a heading and what follows it, up to
   * the next heading of any level.
   *
   * @param markdown - the README.
   * @param calls - calls as {@link ReadmeSectionService.listClientCalls} gives them.
   * @returns the README without those sections, and otherwise byte for byte as it was.
   */
  dropSectionsCalling(markdown: string, calls: ReadonlySet<string>): string {
    return this.splitSections(markdown)
      .filter(
        (section) =>
          !this.listClientCalls(section).some((found) =>
            // `accounts.create.withResponse` still calls `accounts.create`.
            found
              .split('.')
              .some((_, index, names) => calls.has(names.slice(0, index + 1).join('.'))),
          ),
      )
      .join('');
  }

  /** Splits Markdown before each heading. A line that starts with `#` inside a code block is not one. */
  private splitSections(markdown: string): string[] {
    const sections = [''];
    let openFence: string | null = null;
    for (const line of markdown.split(/(?<=\n)/u)) {
      openFence = this.trackFence(line, openFence);
      if (openFence === null && headingPattern.test(line)) {
        sections.push(line);
      } else {
        sections[sections.length - 1] += line;
      }
    }
    return sections;
  }

  /** Gives the fence of the code block that is open after a line, or `null` when none is. */
  private trackFence(line: string, openFence: string | null): string | null {
    const fence = fencePattern.exec(line)?.[1] ?? null;
    if (openFence === null) {
      return fence;
    }
    return fence?.startsWith(openFence) === true ? null : openFence;
  }
}
