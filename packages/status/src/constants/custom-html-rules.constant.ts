import { CustomTextFault } from '../enums/custom-text-fault.enum.js';

/**
 * What a team's own header and footer can be made of (F50, D263): a list of what is allowed, so that whatever HTML gets next
 * is refused until somebody has looked at it. The names are in small letters, as the tokenizer gives them.
 */
export const customHtmlRules = {
  /** Texts, lists, tables, pictures and links. There is no `h1` and no `main`: the page has its own, which say the news. */
  tags: new Set(
    (
      'a abbr address article aside b bdi bdo blockquote br caption cite code dd del details dfn div dl dt em figcaption ' +
      'figure footer h2 h3 h4 h5 h6 header hr i img ins kbd li mark nav ol p pre q s samp section small span strong sub ' +
      'summary sup svg table tbody td tfoot th thead time tr u ul var wbr'
    ).split(' '),
  ),
  /** The tags that have no end. */
  voidTags: new Set(['br', 'hr', 'img', 'wbr']),
  /** What can be in an `svg`: a drawing that stands still. */
  drawingTags: new Set(
    (
      'circle clippath defs desc ellipse g line lineargradient mask path polygon polyline radialgradient rect stop ' +
      'symbol text title tspan use'
    ).split(' '),
  ),
  /**
   * The names of a drawing, which hold words alone. Browsers read a tag in them as HTML, where `<g/>` stays open
   * (https://html.spec.whatwg.org/multipage/parsing.html#html-integration-point, retrieved 2027-01-01).
   */
  wordTags: new Set(['desc', 'title']),
  /** The attributes of every tag, besides `aria-*` and `data-*`. */
  attributes: new Set(['class', 'dir', 'hidden', 'id', 'lang', 'role', 'tabindex', 'title']),
  /** The attributes of one tag. */
  attributesByTag: new Map(
    Object.entries({
      a: ['href', 'hreflang', 'rel', 'target'],
      details: ['open'],
      img: ['alt', 'decoding', 'height', 'loading', 'src', 'width'],
      ol: ['reversed', 'start', 'type'],
      td: ['colspan', 'headers', 'rowspan'],
      th: ['colspan', 'headers', 'rowspan', 'scope'],
      time: ['datetime'],
    }),
  ),
  /** The attributes of an `svg` and of all that is in it. */
  drawingAttributes: new Set(
    (
      'clip-path clip-rule clippathunits cx cy d dominant-baseline dx dy fill fill-opacity fill-rule focusable font-family ' +
      'font-size font-weight fx fy gradienttransform gradientunits height href letter-spacing mask maskunits offset opacity ' +
      'pathlength points preserveaspectratio r rx ry spreadmethod stop-color stop-opacity stroke stroke-dasharray ' +
      'stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity stroke-width text-anchor transform ' +
      'version viewbox width x x1 x2 xlink:href xml:space xmlns xmlns:xlink y y1 y2'
    ).split(' '),
  ),
  /** The schemes of an address that a link can open. */
  linkSchemes: new Set(['https:', 'http:', 'mailto:', 'tel:']),
  /** What the page's own script reads. */
  ownAttributePrefix: 'data-status-',
  /** The ids of the page itself, which links and the names of its parts point at. */
  ownIdPattern:
    /^(?:main|get-updates|parts|past|planned|updates|postmortem|other-pages|(?:event|icon|month)-.*)$/,
  /** The tags that are refused for a reason of their own. Any other one is simply not on the list. */
  faultsByTag: new Map<string, CustomTextFault>([
    ['script', CustomTextFault.script],
    ...['applet', 'embed', 'frame', 'frameset', 'iframe', 'object'].map(
      (tag) => [tag, CustomTextFault.frame] as const,
    ),
    ...['button', 'form', 'input', 'select', 'textarea'].map(
      (tag) => [tag, CustomTextFault.form] as const,
    ),
    ...['link', 'style'].map((tag) => [tag, CustomTextFault.style] as const),
  ]),
} as const;
