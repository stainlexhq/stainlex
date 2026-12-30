import {
  createStatusModule,
  type ISiteComponentFigures,
  type IStatusModuleParts,
  type IStatusReader,
  OverallStatus,
  SiteModelMapperService,
  SiteRowsService,
} from '@stainlex/status';

/** The 90 days before the incidents of the tests. */
const days = {
  firstDay: '2026-10-01',
  lastDay: '2026-12-29',
  startMs: Date.parse('2026-10-01T00:00:00Z'),
};

/**
 * Draws the front page from the database, as the publisher does, so that a spec can compare it with what a screen promised.
 *
 * @param reader - reads the database.
 * @param parts - the clock and the randomness.
 * @returns the HTML that readers get.
 */
export async function readPublicPage(
  reader: IStatusReader,
  parts: IStatusModuleParts,
): Promise<string> {
  const rows = await new SiteRowsService(reader).readRows('page', days);
  if (rows === null) {
    throw new Error('there is no page');
  }
  const open = rows.spans.filter(({ endedAtMs }) => endedAtMs === null);
  const figures = open.map(({ componentId, status }): [string, ISiteComponentFigures] => [
    componentId,
    { shownStatus: status, uptimePercent: null, runs: [] },
  ]);
  const model = new SiteModelMapperService().mapSiteModel({
    ...{ rows, days, linkedPages: new Map() },
    figures: { overallStatus: OverallStatus.minorServiceOutage, components: new Map(figures) },
    provedMailSender: null,
    edition: {
      ...{ serial: 1, changedAtMs: parts.clock.now().getTime(), emergencyFileIds: [] },
      publicUrl: 'https://status.example.com/',
    },
  });
  const assets = {
    ...{ styleKey: 'assets/0a.css', customStyleKey: null },
    ...{ iconKey: 'assets/0b.svg', scriptKey: null },
  };
  const { frontPage } = createStatusModule(parts).createPageServices();
  return frontPage.renderFrontPage(model, assets).toString();
}
