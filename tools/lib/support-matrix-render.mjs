// Renders `docs/targets/support-matrix.md` from what the target writers declare: their release state,
// the artefacts their language profile writes, and their refusal registries (design v1 §6.2).
//
// The function is pure, so its spec can feed it a changed registry and see the page change, and
// `generate-support-matrix.mjs --check` can compare the committed page to a fresh render.

/** How a row's evidence status reads to a user. `unseen` is the UNCONFIRMED of the code and the wiki. */
const evidenceLabels = {
  seen: 'A Stainless SDK shows this shape',
  unseen: 'No Stainless SDK shows this shape',
  unsurveyed: 'No Stainless SDK checked yet',
  notApplicable: 'A mistake in the spec or settings, not an SDK shape',
};

/** The artefact file each artefact kind names, as a user knows it. */
const artefactFiles = {
  readme: 'README.md',
  apiMd: 'api.md',
  organisationFiles: 'CONTRIBUTING.md, SECURITY.md, CODEOWNERS',
  migrationGuide: 'MIGRATION.md',
  license: 'LICENSE',
  stats: '.stats.yml',
  breakingChangeWorkflow: 'the breaking-change workflow',
  mockSpec: 'scripts/mock-spec.json',
};

/** The registry tables that hold the refusals of one option of a target, by the ids' prefix, with their title. */
const optionTables = { mcpServer: 'MCP server (TypeScript option)' };

const migrationGuideKind = 'migrationGuide';
/** The artefact cells of a target with no language profile: the SDK artefacts do not apply to it. */
const notApplicableCell = 'not applicable: no language profile';
const paginationPattern = /paginat/iu;
const ordinal = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

/**
 * Reads the label of an evidence status.
 *
 * @param {string} evidence the status
 * @returns {string} its label
 * @throws {Error} when the status is not one the page knows, so a new status is never shown wrongly
 */
function toEvidenceLabel(evidence) {
  const label = evidenceLabels[evidence];

  if (label === undefined) {
    throw new Error(`Unknown evidence status "${evidence}": add its label to the support matrix.`);
  }

  return label;
}

/**
 * Reads a kind's id as a label for the page: `notYetWritten` is `Not yet written`.
 *
 * @param {string} kind the kind's id
 * @returns {string} the label
 */
function toKindLabel(kind) {
  const words = kind.replace(/([A-Z])/gu, ' $1').toLowerCase();

  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Escapes the text of a table cell.
 *
 * @param {string} text the text
 * @returns {string} the text, with `|` escaped
 */
function toCell(text) {
  return text.replaceAll('|', '\\|');
}

/**
 * Names an artefact kind by the files it writes.
 *
 * @param {string} kind the artefact kind
 * @returns {string} the files, in code format where they are file names
 */
function toArtefactFiles(kind) {
  const files = artefactFiles[kind];

  if (files === undefined) {
    throw new Error(`Unknown artefact kind "${kind}": add its file name to the support matrix.`);
  }

  return files.startsWith('the ')
    ? files
    : files
        .split(', ')
        .map((file) => `\`${file}\``)
        .join(', ');
}

/**
 * Renders a list of artefact kinds as one cell.
 *
 * @param {readonly string[]} kinds the kinds
 * @returns {string} the cell, `none` for an empty list
 */
function toArtefactCell(kinds) {
  return kinds.length === 0 ? 'none' : kinds.map(toArtefactFiles).join('; ');
}

/**
 * Renders the table of targets: one row per writer, then one line for the targets with no writer.
 *
 * @param {import('../interfaces/support-matrix.interface.ts').ISupportMatrixInput} input the input
 * @returns {string[]} the lines
 */
function renderTargetTable(input) {
  const rows = input.targets.map((target) => {
    if (target.writtenArtefacts === null) {
      return `| \`${target.name}\` | ${target.releaseState} | ${notApplicableCell} | ${notApplicableCell} |`;
    }

    const unwritten = input.artefactKinds.filter((kind) => !target.writtenArtefacts.includes(kind));

    return `| \`${target.name}\` | ${target.releaseState} | ${toArtefactCell(target.writtenArtefacts)} | ${toArtefactCell(unwritten)} |`;
  });

  return [
    '## Targets',
    '',
    '| Target | Writer | Artefacts written | Artefacts not written |',
    '|---|---|---|---|',
    ...rows,
    '',
    `Targets with no writer yet: ${input.targetsWithoutWriter.map((name) => `\`${name}\``).join(', ')}.`,
    '',
  ];
}

/**
 * Groups one target's refusals: a table of rows that belongs to an option is one group with a title of its own, and
 * every other row is grouped by its kind of shape.
 *
 * @param {readonly import('../interfaces/support-matrix.interface.ts').ISupportMatrixEntry[]} entries the rows, sorted
 * @param {readonly string[]} kinds the kinds, sorted
 * @returns {import('../interfaces/support-matrix.interface.ts').ISupportMatrixGroup[]} the groups with a row, the kinds first
 */
function listRefusalGroups(entries, kinds) {
  const toTable = (entry) => entry.id.split('.', 1)[0];

  return [
    ...kinds.map((kind) => ({
      title: toKindLabel(kind),
      rows: entries.filter((entry) => entry.row.kind === kind && !(toTable(entry) in optionTables)),
    })),
    ...Object.entries(optionTables).map(([table, title]) => ({
      title,
      rows: entries.filter((entry) => toTable(entry) === table),
    })),
  ].filter(({ rows }) => rows.length > 0);
}

/**
 * Renders one target's refusals, grouped by kind of shape, in the order of the rows' ids.
 *
 * @param {import('../interfaces/support-matrix.interface.ts').ISupportMatrixTarget} target the target
 * @returns {string[]} the lines
 */
function renderTargetRefusals(target) {
  const entries = target.registry
    .filter((entry) => entry.row.isLeftOutWithWarning !== true)
    .sort((left, right) => ordinal(left.id, right.id));
  const kinds = [...new Set(entries.map((entry) => entry.row.kind))].sort(ordinal);
  const lines = [
    `## ${target.name}: shapes not written yet`,
    '',
    `${entries.length} shapes are refused, in ${kinds.length} kinds. The Evidence column says whether a Stainless SDK shows the shape.`,
    '',
  ];

  for (const { title, rows } of listRefusalGroups(entries, kinds)) {
    lines.push(
      `### \`${target.name}\`: ${title}`,
      '',
      '| Row | Not supported | Evidence |',
      '|---|---|---|',
      ...rows.map(
        (entry) =>
          `| \`${entry.id}\` | ${toCell(entry.row.userPhrase)} | ${toEvidenceLabel(entry.row.evidence)} |`,
      ),
      '',
    );
  }

  return lines;
}

/**
 * Renders the shapes a target leaves out with a Warning: it is written without them.
 *
 * @param {import('../interfaces/support-matrix.interface.ts').ISupportMatrixTarget} target the target
 * @returns {string[]} the lines, none for a target with no such shape
 */
function renderLeftOutShapes(target) {
  const entries = target.registry
    .filter((entry) => entry.row.isLeftOutWithWarning === true)
    .sort((left, right) => ordinal(left.id, right.id));

  return entries.length === 0
    ? []
    : [
        `## ${target.name}: left out with a Warning`,
        '',
        `The ${target.name} target is written without these ${entries.length} shapes, and a Warning names each method left out. They never stop it.`,
        '',
        '| Row | Left out | Evidence |',
        '|---|---|---|',
        ...entries.map(
          (entry) =>
            `| \`${entry.id}\` | ${toCell(entry.row.userPhrase)} | ${toEvidenceLabel(entry.row.evidence)} |`,
        ),
        '',
      ];
}

/**
 * Renders what one target writes in a form no Stainless SDK shows, which is not a refusal.
 *
 * @param {import('../interfaces/support-matrix.interface.ts').ISupportMatrixTarget} target the target
 * @returns {string[]} the lines, none for a target with no such form
 */
function renderUnconfirmedForms(target) {
  const forms = [...(target.unconfirmedForms ?? [])].sort((left, right) =>
    ordinal(left.id, right.id),
  );

  return forms.length === 0
    ? []
    : [
        `## ${target.name}: written in an unconfirmed form`,
        '',
        `These ${forms.length} forms are written. No Stainless SDK we have checked shows them, so a Stainless SDK may write them another way.`,
        '',
        '| Row | Form |',
        '|---|---|',
        ...forms.map((form) => `| \`${form.id}\` | ${toCell(form.description)} |`),
        '',
      ];
}

/**
 * Renders the pagination rows of every target: what each refuses, from the registries.
 *
 * @param {import('../interfaces/support-matrix.interface.ts').ISupportMatrixTarget[]} targets the targets
 * @returns {string[]} the lines
 */
function renderPagination(targets) {
  const lines = ['## Pagination', ''];

  for (const target of targets) {
    const entries = target.registry
      .filter(
        (entry) => paginationPattern.test(entry.id) || paginationPattern.test(entry.row.userPhrase),
      )
      .sort((left, right) => ordinal(left.id, right.id));

    lines.push(
      `**${target.name}**: ${entries.length === 0 ? 'no pagination shape is refused.' : 'refused:'}`,
      '',
      ...entries.map((entry) => `- \`${entry.id}\`: ${entry.row.userPhrase}`),
      ...(entries.length === 0 ? [] : ['']),
    );
  }

  return lines;
}

/**
 * Renders the section of what a target writes with a caveat.
 *
 * @param {import('../interfaces/support-matrix.interface.ts').ISupportMatrixInput} input the input
 * @returns {string[]} the lines
 */
function renderCaveats(input) {
  const sdkTargets = input.targets.filter((target) => target.writtenArtefacts !== null);
  const writers = sdkTargets.filter((target) =>
    target.writtenArtefacts.includes(migrationGuideKind),
  );
  const others = sdkTargets.filter((target) => !writers.includes(target));
  const toKeys = (target) =>
    input.migrationKeys
      .filter((entry) => entry.target === target.name)
      .map((entry) => `\`${entry.key}\``);
  const lines = writers.map(
    (target) => `${target.name} writes it when ${toKeys(target).join(' or ')} is set`,
  );
  const unasked = others
    .filter((target) => toKeys(target).length === 0)
    .map((target) => target.name);

  return [
    '## Written with caveats',
    '',
    `- **\`MIGRATION.md\`.** ${lines.join('; ')}. ${others.map((target) => target.name).join(' and ')} write none${unasked.length === others.length ? ', and no setting of theirs asks for one' : ''}.`,
    '- **Skipping members.** By default a shape a target cannot write stops that target. With `stainlex build --skip-unsupported`, each method or model with such a shape is left out instead, exactly as a `skip: [<target>]` on it in `stainless.yml` would leave it out: it is absent from the code, `api.md` and the README, and one `Unsupported/Skipped` Warning names it. A model that a written type still uses takes the methods that use it with it, and a pagination scheme takes every method that uses it. A shape of the client itself still blocks the target. A shape of the generated MCP server alone never does, with or without the flag: the server, or only the part it names, is left out with the same Warning. The build exits 0 when the rest is written and passes its checks, and 1 with `--fail-on warning`.',
    '',
  ];
}

/**
 * Reads one registered writer and its refusal registry as a row of the support matrix.
 *
 * @param {import('../interfaces/support-matrix.interface.ts').ISupportMatrixWriter} writer the writer
 * @param {readonly import('../interfaces/support-matrix.interface.ts').ISupportMatrixEntry[]} registry its refusal registry
 * @param {readonly import('../interfaces/support-matrix.interface.ts').ISupportMatrixForm[]} unconfirmedForms what it writes in an unconfirmed form
 * @returns {import('../interfaces/support-matrix.interface.ts').ISupportMatrixTarget} the row: a writer
 *   with no language profile (M20's docs and OpenAPI targets) writes no SDK artefacts, so `null`
 */
export function toSupportMatrixTarget(writer, registry, unconfirmedForms = []) {
  return {
    name: writer.target,
    releaseState: writer.releaseState,
    writtenArtefacts: writer.languageProfile?.artefactSupport.writtenArtefacts ?? null,
    registry,
    ...(unconfirmedForms.length === 0 ? {} : { unconfirmedForms }),
  };
}

/**
 * Renders the support matrix page.
 *
 * @param {import('../interfaces/support-matrix.interface.ts').ISupportMatrixInput} input the writers' declarations
 * @returns {string} the page, LF-terminated
 */
export function renderSupportMatrix(input) {
  const targets = [...input.targets].sort((left, right) => ordinal(left.name, right.name));

  return [
    '---',
    'title: Target support matrix',
    'description: "Which shapes each stainlex target writes, and which it refuses, generated from the writers\' refusal registries."',
    'order: 2',
    '---',
    '',
    '# Target support matrix',
    '',
    '<!-- Generated by tools/generate-support-matrix.mjs from the target writers. Do not edit: run `node tools/generate-support-matrix.mjs`. `pnpm harness` fails when this page is stale. -->',
    '',
    'Everything not listed on this page is written.',
    '',
    "A shape a target cannot write yet stops that target's build with `Unsupported/NotYetWritten`, naming the shape. This page lists every such shape, by target and kind, and apart from them the shapes a target only leaves out.",
    '',
    ...renderTargetTable({ ...input, targets }),
    ...renderCaveats({ ...input, targets }),
    ...renderPagination(targets),
    ...targets.flatMap((target) => [
      ...renderTargetRefusals(target),
      ...renderLeftOutShapes(target),
      ...renderUnconfirmedForms(target),
    ]),
  ]
    .join('\n')
    .replace(/\n{3,}/gu, '\n\n')
    .trimEnd()
    .concat('\n');
}
