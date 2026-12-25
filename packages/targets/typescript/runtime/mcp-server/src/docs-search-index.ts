import MiniSearch from 'minisearch';

/** One thing the documentation search can find: an API method, or a section of a Markdown page. */
export interface Doc {
  /** What it is called: the method's call in every language, or the section's heading. */
  name: string;
  /** Where it is: the method's URL path, or the page's file name. */
  path: string;
  /** What it says. */
  text: string;
  /** The one language it is about; leave it out for a doc that suits every language. */
  language?: string;
  /** Writes the doc as Markdown, for a reader who works in one language. */
  render: (language: string, isVerbose: boolean) => string;
}

/** A match in one of these fields counts more than a match in the text. */
const titleFields = ['name', 'path'];

/** What a query word adds to a doc's rank. A word in a title always beats the same word in a text. */
const titleWeight = 1;
const textWeight = 0.4;

/** Words that say nothing about the subject. A query of nothing else is searched as it is. */
const commonWords = new Set(
  'a an and are as at be by can do does for from how i in is it me my of on or that the this to what with'.split(
    ' ',
  ),
);

/** Splits text into words, so that `createAccount` and `/accounts/{account_id}` are found by their parts. */
function splitWords(text: string): string[] {
  return text
    .replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== '');
}

/** Lets a word match in any case, and in the plural or the singular. */
function normalizeWord(word: string): string {
  const lowered = word.toLowerCase();
  return /[^s]s$/u.test(lowered) && lowered.length > 3 ? lowered.slice(0, -1) : lowered;
}

/** Full-text search over the API's documentation. It runs in memory, with no network. */
export class DocsSearchIndex {
  private readonly miniSearch = new MiniSearch<Doc & { id: number }>({
    fields: [...titleFields, 'text'],
    tokenize: splitWords,
    processTerm: normalizeWord,
  });

  constructor(private readonly docs: readonly Doc[]) {
    this.miniSearch.addAll(docs.map((doc, id) => ({ ...doc, id })));
  }

  /** Finds the docs that match a query and suit a language, the best match first. */
  search(query: string, language: string): Doc[] {
    const words = [...new Set(splitWords(query).map(normalizeWord))];
    const subjectWords = words.filter((word) => !commonWords.has(word));
    const ranks = new Map<number, { weight: number; score: number }>();
    for (const word of subjectWords.length > 0 ? subjectWords : words) {
      for (const { id, match, score } of this.searchWord(word)) {
        const isInTitle = Object.values(match).some((fields) =>
          fields.some((field) => titleFields.includes(field)),
        );
        const rank = ranks.get(id as number) ?? { weight: 0, score: 0 };
        rank.weight += isInTitle ? titleWeight : textWeight;
        rank.score += score;
        ranks.set(id as number, rank);
      }
    }
    // The id settles a tie, so the same query always gives the same order.
    return [...ranks]
      .sort(([idA, a], [idB, b]) => b.weight - a.weight || b.score - a.score || idA - idB)
      .flatMap(([id]) => this.docs[id] ?? [])
      .filter((doc) => doc.language === undefined || doc.language === language);
  }

  /** Looks a word up as it is, or as the start of a longer one. A word found nowhere may be misspelt. */
  private searchWord(word: string): ReturnType<MiniSearch['search']> {
    const found = this.miniSearch.search(word, { prefix: word.length > 2 });
    return found.length > 0 ? found : this.miniSearch.search(word, { fuzzy: 1 / 3 });
  }
}
