/**
 * The drawing part of `@stainlex/status`'s public surface (F50, design part 3 §11), re-exported whole by `index.ts`: what
 * draws the public page, and the HTML, icons and marks the admin shares with it.
 */
export { type HtmlValue, safeHtml, type SafeHtml } from './services/safe-html.function.js';
export { logoHeight, renderBrand, renderLetterIcon } from './services/brand.function.js';
export type { PageBrand } from './interfaces/i-page-brand.js';
export {
  isColourText,
  leastTextContrast,
  measureAccentContrast,
  resolveReadableAccent,
} from './services/accent-colour.function.js';
export { writeBrandStyle } from './services/brand-style.function.js';
export type { FixedPageTheme } from './constants/accent-backgrounds.constant.js';
export { toAssetKey } from './services/to-asset-key.function.js';
export { toDataAddress } from './services/to-data-address.function.js';
export { isSafeLink } from './services/page-address.function.js';
export { CustomHtmlService } from './services/custom-html.service.js';
export { CustomStyleService } from './services/custom-style.service.js';
export { CustomTextFault } from './enums/custom-text-fault.enum.js';
export { customTextLimits } from './constants/custom-text-limits.constant.js';
export type { ICustomTextProblem } from './interfaces/i-custom-text-problem.js';
export { ImageKind } from './enums/image-kind.enum.js';
export { ImageKindService } from './services/image-kind.service.js';
export type { PagePreviewService } from './services/page-preview.service.js';
export type { PageSettingsService } from './services/page-settings.service.js';
export { readPageFields } from './services/read-page-fields.function.js';
export { PageTheme } from './enums/page-theme.enum.js';
export type { PageFields } from './interfaces/i-page-fields.js';
export { pageIcons } from './constants/page-icons.constant.js';
export type { PageState } from './interfaces/i-page-state.js';
export { stateByStatus } from './constants/page-states.constant.js';
export { pageWords } from './constants/page-words.constant.js';
export { resolveIncidentState } from './services/event-state.function.js';
export type { IIncidentMarkSource } from './interfaces/i-incident-mark-source.js';
export { PageTimeService } from './services/page-time.service.js';
export { IncidentMarkdownService } from './services/incident-markdown.service.js';
export { toApiV2Body, toApiV2PartName, toApiV2Status } from './services/api-v2-event.function.js';
export type { ApiV2EventStatus } from './interfaces/i-api-v2-event.js';
export type { IApiV2AffectedComponent } from './interfaces/i-api-v2-affected-component.js';
export type { ApiV2SummaryService } from './services/api-v2-summary.service.js';
export type { FeedDocumentService } from './services/feed-document.service.js';
export type { FrontPageService } from './services/front-page.service.js';
export type { HistoryPageService } from './services/history-page.service.js';
export type { IncidentPageService } from './services/incident-page.service.js';
export type { NotFoundPageService } from './services/not-found-page.service.js';
export type { UptimePageService } from './services/uptime-page.service.js';
export type { PageAssetService } from './services/page-asset.service.js';
export type { IPageAssetKeys } from './interfaces/i-page-asset-keys.js';
export type { IPageAssets } from './interfaces/i-page-assets.js';
export type { IPageFile } from './interfaces/i-page-file.js';
export type { IStatusPageServices } from './interfaces/i-status-page-services.js';
