import type { McpMethod } from './methods-resolver.js';

/** One path template, read as a request to it is read, with the methods that have it. */
export interface RequestTemplate {
  httpMethod: string;
  /** Its decoded parts between two slashes, each parameter in them as one `parameterMark`. */
  segments: readonly string[];
  /** The methods that send this one request, in the SDK's order. */
  methods: readonly McpMethod[];
}

/** What the templates say of a request. `unmatched`: no template matches it. */
export type RequestVerdict = 'allowed' | 'refused' | 'unmatched';

/** Stands for a parameter in a template's segment. No decoded path holds it: a path with a control character is refused. */
const parameterMark = '\0';

/** A path parameter in a template. */
const parameterPattern = /\{[^}]*\}/g;

/** What a decoded segment must not hold: servers disagree on where a path with one of these leads. */
const ambiguousTextPattern = /[\\\p{Cc}]|%[0-9a-f]{2}/iu;

/**
 * The ways servers read one path. A template and a request are always read the same way.
 *
 * The first is as it is sent. The others ignore a final slash, take an encoded slash for one between two segments, or do
 * both; the last drops every empty segment too.
 */
const readings: ReadonlyArray<(segments: readonly string[]) => readonly string[]> = [
  (segments): readonly string[] => segments,
  dropFinalSlash,
  splitEncodedSlashes,
  (segments): readonly string[] => dropFinalSlash(splitEncodedSlashes(segments)),
  (segments): readonly string[] => splitEncodedSlashes(segments).filter((segment) => segment !== ''),
];

/** Whether a request to the path template can be judged. One to a template that cannot is always refused. */
export function isReadableTemplate(httpPath: string): boolean {
  return readTemplate(httpPath) !== undefined;
}

/** Gathers the methods that send the same request, whatever the names of its parameters, under their one template. */
export function groupByTemplate(methods: readonly McpMethod[]): RequestTemplate[] {
  const templates = new Map<
    string,
    { httpMethod: string; segments: readonly string[]; methods: McpMethod[] }
  >();
  for (const method of methods) {
    const { httpMethod, httpPath } = method;
    const readSegments = readTemplate(httpPath);
    const segments = readSegments ?? cutTemplate(httpPath).split('/').slice(1);
    // A template that cannot be read stays apart from one that reads as the same text.
    const key = JSON.stringify([httpMethod, readSegments !== undefined, segments]);
    const template = templates.get(key) ?? { httpMethod, segments, methods: [] };
    template.methods.push(method);
    templates.set(key, template);
  }
  return [...templates.values()];
}

/**
 * Creates the judge of requests. A request is refused when, in any of the ways servers read a path, one of the templates
 * that decide it is not allowed: those that match, without each one that another match is narrower than.
 */
export function createRequestJudge(
  templates: readonly RequestTemplate[],
  isTemplateAllowed: (template: RequestTemplate) => boolean,
): (httpMethod: string, segments: readonly string[]) => RequestVerdict {
  const judged = templates.map((template) => ({ ...template, isAllowed: isTemplateAllowed(template) }));
  // Some servers ignore the case of a path and some do not, so a request must be allowed either way.
  const views = readings.flatMap((read) =>
    [false, true].map((isCaseIgnored) => {
      const view = (segments: readonly string[]): readonly string[] =>
        read(segments).map((segment) => (isCaseIgnored ? segment.toLowerCase() : segment));
      const root = createNode();
      for (const { httpMethod, segments, isAllowed } of judged) {
        // The text as it is written tells two templates apart that differ only by case.
        addTemplate(root, [httpMethod, ...view(segments)], { writtenSegments: read(segments), isAllowed });
      }
      return { view, root };
    }),
  );
  return (httpMethod, segments) => {
    const [asSent, ...others] = views.map(({ view, root }): RequestVerdict => {
      const matches = findTemplates(root, [httpMethod.toLowerCase(), ...view(segments)]);
      const deciding = matches.filter(
        (match) => !matches.some((other) => isNarrower(other.writtenSegments, match.writtenSegments)),
      );
      if (deciding.length === 0) {
        return 'unmatched';
      }
      return deciding.every(({ isAllowed }) => isAllowed) ? 'allowed' : 'refused';
    });
    return others.includes('refused') ? 'refused' : (asSent ?? 'unmatched');
  };
}

/** A template in one view, once a request matches its segments. */
interface JudgedTemplate {
  writtenSegments: readonly string[];
  isAllowed: boolean;
}

/**
 * The templates that start with the same segments. A request is compared to the segments that can follow and not to every
 * template, so judging one request for each method does not take the square of their number.
 */
interface TemplateNode {
  /** What follows a segment of plain text. */
  texts: Map<string, TemplateNode>;
  /** What follows a segment with a parameter in it. */
  patterns: Map<string, TemplateNode>;
  /** The templates that end here. */
  templates: JudgedTemplate[];
}

function createNode(): TemplateNode {
  return { texts: new Map(), patterns: new Map(), templates: [] };
}

function addTemplate(root: TemplateNode, segments: readonly string[], template: JudgedTemplate): void {
  let node = root;
  for (const segment of segments) {
    const children = segment.includes(parameterMark) ? node.patterns : node.texts;
    const child = children.get(segment) ?? createNode();
    children.set(segment, child);
    node = child;
  }
  node.templates.push(template);
}

/** Finds the templates whose every segment fits the request's. */
function findTemplates(root: TemplateNode, segments: readonly string[]): readonly JudgedTemplate[] {
  let nodes = [root];
  for (const segment of segments) {
    nodes = nodes.flatMap(({ texts, patterns }) => [
      ...[texts.get(segment)].filter((node) => node !== undefined),
      ...[...patterns].filter(([pattern]) => matchSegment(pattern, segment)).map(([, node]) => node),
    ]);
  }
  return nodes.flatMap(({ templates }) => templates);
}

/** Splits a path into its decoded segments, or gives nothing for a path servers could read in more than one way. */
export function readPath(path: string): string[] | undefined {
  const [pathname = ''] = path.split('?', 1);
  if (!pathname.startsWith('/') || /[#;]/.test(pathname)) {
    return undefined;
  }
  const encoded = pathname.split('/').slice(1);
  try {
    const segments = encoded.map((segment) => decodeURIComponent(segment));
    const isClear = segments.every(
      (segment, index) =>
        !ambiguousTextPattern.test(segment) &&
        !segment.split('/').some((part) => part === '.' || part === '..') &&
        // Only a final slash may leave a segment empty.
        (segment !== '' || index === segments.length - 1),
    );
    return isClear ? segments : undefined;
  } catch {
    // The path is not valid percent-encoding.
    return undefined;
  }
}

/** Reads a template as `readPath` reads a request to it, or gives nothing when every request to it is refused. */
function readTemplate(httpPath: string): string[] | undefined {
  const pathname = cutTemplate(httpPath);
  const example = pathname.split(parameterMark).join('x');
  return readPath(example) === undefined ? undefined : (
      pathname
        .split('/')
        .slice(1)
        .map((segment) => decodeURIComponent(segment))
    );
}

/** Marks a template's parameters and cuts it at a `?` or a `#`, as what follows is not part of the path. */
function cutTemplate(httpPath: string): string {
  const [pathname = ''] = httpPath.replace(parameterPattern, parameterMark).split(/[?#]/, 1);
  return pathname;
}

/** Drops the empty segment that a final slash leaves. */
function dropFinalSlash(segments: readonly string[]): readonly string[] {
  return segments.at(-1) === '' ? segments.slice(0, -1) : segments;
}

/** Takes every encoded slash for one between two segments. */
function splitEncodedSlashes(segments: readonly string[]): readonly string[] {
  return segments.flatMap((segment) => segment.split('/'));
}

/** Whether a template is narrower than another that matches the same request: narrower in a segment, and wider in none. */
function isNarrower(segments: readonly string[], others: readonly string[]): boolean {
  const pairs = segments.map((segment, index) => [segment, others[index] ?? ''] as const);
  return (
    pairs.some(([segment, other]) => segment !== other) &&
    // Two different segments of one width only overlap, so neither template is then the narrower.
    pairs.every(([segment, other]) => segment === other || measureWidth(segment) < measureWidth(other))
  );
}

/** Measures how much a template's segment matches: 0 for text, 1 for text with a parameter in it, 2 for a parameter. */
function measureWidth(segment: string): number {
  if (segment === parameterMark) {
    return 2;
  }
  return segment.includes(parameterMark) ? 1 : 0;
}

/**
 * Whether a decoded segment fits a template's: every parameter stands for at least one character.
 *
 * It takes the first place each text fits, which no later choice can better, so its time grows only with the length. A
 * regular expression would try them all.
 */
function matchSegment(templateSegment: string, segment: string): boolean {
  const [first = '', ...rest] = templateSegment.split(parameterMark);
  const last = rest.pop();
  if (last === undefined) {
    return segment === first;
  }
  if (!segment.startsWith(first) || !segment.endsWith(last)) {
    return false;
  }
  let end = first.length;
  for (const text of rest) {
    const start = segment.indexOf(text, end + 1);
    if (start === -1) {
      return false;
    }
    end = start + text.length;
  }
  return segment.length - last.length > end;
}
